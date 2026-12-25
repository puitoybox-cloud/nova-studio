import unittest
from struct import pack
from compare_midi import compare, parse


def delta(t):
    out = bytes([t & 127])
    while t >= 128:
        t >>= 7
        out = bytes([128 | (t & 127)]) + out
    return out


def chunk(name, data):
    return name + pack(">I", len(data)) + data


def song(ppq=96, channel=1, key=51, velocity=92, release=9, conductor=4, duration=None):
    header = chunk(b"MThd", pack(">HHH", 1, 2, ppq))
    def end(t):
        return delta(t) + bytes.fromhex("ff2f00")
    meta = bytes.fromhex("00ff510307a120") + end(conductor*ppq)
    note = delta(ppq) + bytes([143+channel, key, velocity])
    note += delta(duration or ppq) + bytes([127+channel, key, release])
    return header + chunk(b"MTrk", meta) + chunk(b"MTrk", note + end(ppq*2))


class MidiComparison(unittest.TestCase):
    def test_scale(self):
        for track in compare(song(), song(ppq=960))["tracks"]:
            self.assertEqual(track["removed"] + track["added"], 0)
            self.assertTrue(track["equal_eot"] and track["equal_other_events"])

    def test_conductor(self):
        meta, part = compare(song(), song(conductor=8))["tracks"]
        self.assertFalse(meta["equal_eot"])
        self.assertTrue(part["equal_eot"])
        self.assertEqual(part["added"], 0)

    def test_channel(self):
        part = compare(song(), song(channel=8))["tracks"][1]
        self.assertEqual((part["removed"], part["added"]), (1, 1))
        self.assertTrue(part["equal_except_channel"])

    def test_shift(self):
        part = compare(song(), song(channel=5, key=63))["tracks"][1]
        self.assertFalse(part["equal_except_channel"])
        self.assertEqual(part["exact_pitch_shift_ignoring_channels"], 12)

    def test_velocity(self):
        for change in (dict(release=0), dict(velocity=67)):
            part = compare(song(), song(**change))["tracks"][1]
            self.assertFalse(part["equal_timing_velocity"])
            self.assertTrue(part["equal_timing"])

    def test_tick(self):
        part = compare(song(), song(ppq=960, duration=961))["tracks"][1]
        self.assertTrue(part["equal_start"])
        self.assertFalse(part["equal_timing"])

    def test_running_status(self):
        raw = chunk(b"MThd", pack(">HHH", 0, 1, 24))
        data = bytes.fromhex("0090345f00345f18340018340000ff2f00")
        track = parse(raw + chunk(b"MTrk", data))[1][0]
        self.assertEqual(track["overlap"], 1)
        self.assertEqual([n[1] for n in track["notes"]], [1, 2])

    def test_truncation(self):
        with self.assertRaises(ValueError):
            parse(song()[:-1])


if __name__ == "__main__":
    unittest.main()
