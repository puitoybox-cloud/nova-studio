"""Local ONNX embeddings for Japanese material descriptions."""
import math
import threading
from pathlib import Path


class MaterialRanker:
    def __init__(self, directory, *, family="ruri"):
        self.directory = Path(directory)
        self.family = family
        self.lock = threading.Lock()
        self.session = None

    def _load(self):
        from tokenizers import Tokenizer
        import onnxruntime as ort

        tokenizer = Tokenizer.from_file(str(self.directory / 'tokenizer.json'))
        tokenizer.enable_truncation(max_length=192)
        tokenizer.enable_padding(pad_id=tokenizer.token_to_id('<pad>'), pad_token='<pad>')
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        session = ort.InferenceSession(str(self.directory / 'model.onnx'),
                                       sess_options=options, providers=['CPUExecutionProvider'])
        self.tokenizer, self.session = tokenizer, session

    def _embed(self, texts):
        import numpy as np

        result = []
        for offset in range(0, len(texts), 8):
            batch = self.tokenizer.encode_batch(texts[offset:offset + 8])
            ids = np.array([item.ids for item in batch], dtype=np.int64)
            mask = np.array([item.attention_mask for item in batch], dtype=np.int64)
            values = {'input_ids': ids, 'attention_mask': mask,
                      'token_type_ids': np.zeros_like(ids)}
            inputs = {item.name: values[item.name] for item in self.session.get_inputs()}
            hidden = self.session.run(['last_hidden_state'], inputs)[0]
            pooled = (hidden * mask[..., None]).sum(axis=1) / mask.sum(axis=1, keepdims=True)
            result.extend(pooled / np.maximum(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12))
        return np.asarray(result)

    def rank(self, query, descriptions):
        if (not isinstance(query, str) or not 1 <= len(query.strip()) <= 240
                or not isinstance(descriptions, list) or not 1 <= len(descriptions) <= 128
                or any(not isinstance(item, str) or not 1 <= len(item.strip()) <= 1600
                       for item in descriptions)):
            raise ValueError('invalid-material-semantic-query')
        with self.lock:
            if self.session is None:
                self._load()
            query_prefix, document_prefix = {
                'ruri': ('検索クエリ: ', '検索文書: '),
                'e5': ('query: ', 'passage: '),
                'minilm': ('', ''),
            }[self.family]
            texts = [query_prefix + query, *[document_prefix + text for text in descriptions]]
            vectors = self._embed(texts)
        scores = vectors[1:] @ vectors[0]
        if not all(math.isfinite(score) for score in scores):
            raise ValueError('invalid-material-embedding')
        return scores.tolist()
