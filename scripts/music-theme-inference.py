"""Capture reproducible ONNX inputs and pitches before and after chord projection."""
from pathlib import Path
import json
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/music-local-generation'))
from compose import compose


def run(weights, folder):
    root = Path(folder)
    for batch, seed in enumerate((74901, 75910)):
        settings = dict(seed=seed, events=96, bpm=170, max_ticks=15360,
                        key='C', pitch_min=57, pitch_max=77, numerator=4,
                        denominator=4, description='明るい', genre='pop', chords='')
        result = compose(weights, root / str(batch), **settings)
        assert result['synthetic'] is False and result['performance']['onnxCalls']['base'] > 0
        assert all(c['beforeProjection'] and c['notes'] > 0 for c in result['candidates'])
        (root / str(batch) / 'settings.json').write_text(json.dumps(settings, ensure_ascii=False))


if __name__ == '__main__':
    run(*sys.argv[1:])
