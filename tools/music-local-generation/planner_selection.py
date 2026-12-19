"""Persist a gated selection between explicitly configured loopback planners."""
import hashlib
import json
import os
import tempfile
import threading
from http.client import HTTPConnection
from pathlib import Path

PLANNER_WEIGHTS = {
    'qwen2.5': '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e',
    'qwen3': '061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a',
}


def read_config(path):
    with path.open('rb') as stream:
        return json.loads(stream.read(16385))


class PlannerSelection:
    def __init__(self, manifest, state_path, web_root, host_port):
        manifest, state_path = manifest.resolve(), state_path.resolve()
        if any(path.is_relative_to(web_root) for path in (manifest, state_path)) or manifest == state_path:
            raise ValueError('planner-config-must-be-outside-web-root')
        data = read_config(manifest)
        profiles = data.get('profiles')
        if not isinstance(profiles, dict) or not profiles or not set(profiles) <= PLANNER_WEIGHTS.keys():
            raise ValueError('unknown-planner-profile')
        self.profiles = {}
        ports = {host_port}
        for name, config in profiles.items():
            port = config['port']
            path = Path(config['weights']).resolve()
            if type(port) is not int or not 1024 <= port <= 65535 or port in ports or path.is_relative_to(web_root):
                raise ValueError('invalid-planner-profile')
            ports.add(port)
            self.profiles[name] = (port, path)
        self.state_path = state_path
        self.state = read_config(state_path) if state_path.exists() else {'active':data['initial'], 'previous':None}
        # New state records identify the verified rollback destination by
        # profile and pinned digest, independently of the manifest default.
        if not isinstance(self.state, dict):
            raise ValueError('invalid-saved-planner-selection')
        pinned = self.state.pop('rollbackSha256', None)
        active_pin = self.state.pop('activeSha256', None)
        if set(self.state) != {'active','previous'} or self.state['active'] not in self.profiles or (
            self.state['previous'] is not None and self.state['previous'] not in self.profiles):
            raise ValueError('invalid-saved-planner-selection')
        if active_pin is not None and active_pin != PLANNER_WEIGHTS[self.state['active']]:
            raise ValueError('planner-active-revision-changed')
        # Legacy versions stored the rejected upgrade as 'previous' after
        # rollback. At the initial profile that pointer is never a downgrade.
        previous = self.state['previous']
        if previous:
            legacy_upgrade = pinned is None and self.state['active'] == data['initial']
            if legacy_upgrade or (pinned is not None and pinned != PLANNER_WEIGHTS[previous]):
                self.state['previous'] = None
        self.lock = threading.Lock()
        self.verify(self.state['active'])

    def active(self):
        return self.state['active']

    def port(self):
        return self.profiles[self.active()][0]

    def verify(self, name):
        if name not in self.profiles:
            raise ValueError('unknown-planner-profile')
        port, weights = self.profiles[name]
        with weights.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != PLANNER_WEIGHTS[name]:
                raise ValueError('unapproved-planner-model-hash')
        connection = HTTPConnection('127.0.0.1', port, timeout=5)
        try:
            connection.request('GET', '/props')
            response = connection.getresponse()
            if response.status != 200:
                raise ValueError('planner-profile-unavailable')
            actual_path = json.loads(response.read(65537)).get('model_path')
            if not isinstance(actual_path, str) or not Path(actual_path).is_absolute() or Path(actual_path).resolve() != weights:
                raise ValueError('planner-profile-loaded-path-mismatch')
        finally:
            connection.close()
        return port

    def switch(self, target, expected, qualify, *, restore=False):
        if (not restore and not isinstance(target, str)) or not isinstance(expected, str):
            raise ValueError('invalid-planner-selection-request')
        if not self.lock.acquire(blocking=False):
            raise ValueError('planner-selection-busy')
        try:
            if expected != self.active():
                raise ValueError('planner-selection-stale')
            if restore:
                target = self.state['previous']
                if target is None:
                    raise ValueError('planner-previous-profile-unavailable')
            if target == expected:
                return {**self.state}
            port = self.verify(target)
            if not restore:
                qualify(port)
                self.verify(target)
            # A rollback consumes its destination. A later upgrade, even to
            # the same weights, must pass the current quality checks again.
            next_state = {'active': target, 'previous': None if restore else expected}
            with tempfile.NamedTemporaryFile('w', dir=self.state_path.parent, delete=False) as stream:
                temporary = Path(stream.name)
                try:
                    saved = dict(next_state, activeSha256=PLANNER_WEIGHTS[target])
                    if not restore:
                        saved['rollbackSha256'] = PLANNER_WEIGHTS[expected]
                    json.dump(saved, stream)
                    stream.flush()
                    os.fsync(stream.fileno())
                    os.replace(temporary, self.state_path)
                finally:
                    temporary.unlink(missing_ok=True)
            self.state = next_state
            # The HTTP response describes the transition, not eligibility.
            return {'active': target, 'previous': expected}
        finally:
            self.lock.release()
