"""Read-only SMF diagnostics. Pair tracks by index, repeated same-key notes FIFO.
All time comparisons use exact rational quarter notes. Python 3, no dependencies.
"""
from collections import Counter, defaultdict, deque
from fractions import Fraction
from io import BytesIO
from struct import unpack
import json
import sys


def read(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("Truncated MIDI")
    return data


def vlq(stream):
    value = 0
    for _ in range(4):
        byte = read(stream, 1)[0]
        value = value * 128 + (byte & 127)
        if byte < 128:
            return value
    raise ValueError("Invalid MIDI variable length")


def chunk(stream, expected):
    if read(stream, 4) != expected:
        raise ValueError("Missing " + expected.decode())
    return read(stream, unpack(">I", read(stream, 4))[0])


def parse_track(data, ppq):
    stream = BytesIO(data)
    active = defaultdict(deque)
    notes, events = [], []
    running = None
    tick = 0
    overlap = 0
    while True:
        tick += vlq(stream)
        time = Fraction(tick, ppq)
        status = read(stream, 1)[0]
        if status < 128:
            if running is None:
                raise ValueError("Missing running status")
            stream.seek(-1, 1)
            status = running
        running = status if status < 240 else None
        if status == 255:
            kind = read(stream, 1)[0]
            payload = read(stream, vlq(stream))
            if kind == 47:
                if payload or stream.read(1) or any(active.values()):
                    raise ValueError("Invalid EOT or unclosed notes")
                return dict(notes=notes, events=events, end=time, overlap=overlap)
            events.append((time, "meta_%02x" % kind, payload.hex()))
        elif status in (240, 247):
            events.append((time, status, read(stream, vlq(stream)).hex()))
        elif status >= 240:
            raise ValueError("Invalid SMF status")
        else:
            kind, channel = status >> 4, (status & 15) + 1
            payload = read(stream, 1 if kind in (12, 13) else 2)
            if max(payload) > 127:
                raise ValueError("Invalid data byte")
            if kind not in (8, 9):
                events.append((time, status, payload.hex()))
                continue
            pitch, velocity = payload
            queue = active[channel, pitch]
            if kind == 9 and velocity:
                overlap += int(bool(queue))
                queue.append((time, velocity))
            else:
                if not queue:
                    raise ValueError("Unexpected note-off")
                start, attack = queue.popleft()
                notes.append((start, time-start, pitch, channel, attack, velocity))


def parse(data):
    stream = BytesIO(data)
    fmt, count, ppq = unpack(">HHH", chunk(stream, b"MThd")[:6])
    if fmt not in (0, 1) or not 0 < ppq < 32768:
        raise ValueError("Only SMF 0/1 with metrical timing supported")
    return ppq, [parse_track(chunk(stream, b"MTrk"), ppq) for _ in range(count)]


def summary(track, ppq):
    notes = track["notes"]
    pitches = [n[2] for n in notes]
    return dict(count=len(notes), eot_ticks=int(track["end"] * ppq),
                last_off_ticks=max((int((n[0]+n[1])*ppq) for n in notes), default=None),
                channels=sorted({n[3] for n in notes}), overlap=track["overlap"],
                pitches=[min(pitches), max(pitches)] if pitches else [],
                events=track["events"][:20], event_count=len(track["events"]))


def compare(source, returned):
    pa, a = parse(source)
    pb, b = parse(returned)
    result = dict(ppq=[pa, pb], tracks=[])
    for i in range(max(len(a), len(b))):
        row = dict(index=i, source=summary(a[i], pa) if i<len(a) else None,
                   returned=summary(b[i], pb) if i<len(b) else None)
        result["tracks"].append(row)
        if i >= min(len(a), len(b)):
            continue
        x, y = a[i]["notes"], b[i]["notes"]
        row.update(removed=sum((Counter(x)-Counter(y)).values()),
                   added=sum((Counter(y)-Counter(x)).values()),
                   equal_eot=a[i]["end"] == b[i]["end"],
                   equal_other_events=Counter(a[i]["events"]) == Counter(b[i]["events"]))
        for name, fields in (("start", (0,)), ("timing", (0,1)),
                             ("timing_velocity", (0,1,4,5)),
                             ("except_channel", (0,1,2,4,5))):
            def project(notes):
                return Counter(tuple(n[f] for f in fields) for n in notes)
            row["equal_"+name] = project(x) == project(y)
        if x and len(x) == len(y):
            shift = min(n[2] for n in y) - min(n[2] for n in x)
            if Counter((t,d,p+shift,v,r) for t,d,p,c,v,r in x) == Counter(
                    (t,d,p,v,r) for t,d,p,c,v,r in y):
                row["exact_pitch_shift_ignoring_channels"] = shift
    return result


if __name__ == "__main__":
    from pathlib import Path
    if len(sys.argv) != 3:
        sys.exit("Usage: python3 compare_midi.py source.mid returned.mid")
    print(json.dumps(compare(*(Path(p).read_bytes() for p in sys.argv[1:])),
                     default=str, indent=2))
