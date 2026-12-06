"""Start the model shipped in the Intel app on first use, within the engine's process group."""

import secrets
import socket
import subprocess
import time
from contextlib import closing
from http.client import HTTPConnection, HTTPException

MODEL_FILE = 'qwen2.5-1.5b-instruct-q4_k_m.gguf'
MODEL_NAME = 'qwen2.5'


class PackagedPlanner:
    def __init__(self, directory):
        self.server = directory / 'llama-server'
        self.model = directory / MODEL_FILE
        self.child = None
        self.endpoint = None

    def connect(self):
        if self.child is not None and self.child.poll() is None:
            return self.endpoint
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', 0))
            port = probe.getsockname()[1]
        token = secrets.token_urlsafe(32)
        alias = 'nova-qwen2.5-' + secrets.token_hex(8)
        try:
            self.child = subprocess.Popen([
                str(self.server), '--model', str(self.model), '--host', '127.0.0.1',
                '--port', str(port), '--alias', alias, '--api-key', token,
                '--no-webui', '--reasoning', 'off', '-c', '4096', '-t', '4', '-ngl', '0',
            ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            deadline = time.monotonic() + 55
            while self.child.poll() is None and time.monotonic() < deadline:
                with closing(HTTPConnection('127.0.0.1', port, timeout=1)) as connection:
                    try:
                        connection.request('GET', '/v1/models', headers={'Authorization': 'Bearer ' + token})
                        response = connection.getresponse()
                        if response.status == 200 and alias.encode() in response.read(65537):
                            self.endpoint = (port, token)
                            return self.endpoint
                    except (OSError, HTTPException):
                        pass
                time.sleep(.25)
        except OSError:
            pass
        self.close()
        raise ValueError('packaged-planner-startup-failed')

    def close(self):
        child, self.child = self.child, None
        self.endpoint = None
        if child is not None and child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=2)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()
