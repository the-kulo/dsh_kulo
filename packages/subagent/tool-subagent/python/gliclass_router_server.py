"""GLiClass model-router HTTP server, spawned and supervised by dsh.

Binds the loopback socket itself so an OS-assigned port is known before the
server starts, then prints one JSON readiness frame on stdout. Diagnostics go
to stderr only.
"""
import argparse
import json
import socket
import time
from contextlib import asynccontextmanager

import torch
import uvicorn
from fastapi import FastAPI
from pydantic import BaseModel
from transformers import AutoTokenizer

from gliclass import GLiClassModel, ZeroShotClassificationPipeline

# Descriptive labels are load-bearing: bare nature names measured 58.3%
# accuracy versus 86.1% with descriptions on the offline sample set.
NATURE_LABELS = [
    'code: writing, modifying, fixing, or debugging software code',
    'test: writing tests, running a test suite, or making tests deterministic',
    'research: analysis, investigation, comparison, or literature review',
    'discussion: opinions, pros and cons, design debate, team process',
    'sensitive: credentials, secrets, API keys, tokens, passwords, authentication, authorization',
    'simple: translation, summarization, formatting, email, or casual questions',
]


class ClassifyRequest(BaseModel):
    text: str
    labels: list[str] | None = None
    threshold: float = 0.0


class ClassifyResponse(BaseModel):
    top: str
    scores: dict[str, float]
    elapsed_ms: float


def strip_label(label: str) -> str:
    return label.split(':', 1)[0].strip()


def build_app(model_dir: str, ready) -> FastAPI:
    device = 'cuda:0' if torch.cuda.is_available() else 'cpu'
    model = GLiClassModel.from_pretrained(model_dir)
    tokenizer = AutoTokenizer.from_pretrained(model_dir)
    pipeline = ZeroShotClassificationPipeline(
        model, tokenizer, classification_type='multi-label', device=device,
    )
    pipeline('warm up', NATURE_LABELS, threshold=0.0)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        ready()
        yield

    app = FastAPI(title='dsh model router', lifespan=lifespan)

    @app.get('/health')
    def health() -> dict:
        return {'ok': True, 'model': model_dir, 'labels': len(NATURE_LABELS)}

    @app.post('/v1/classify', response_model=ClassifyResponse)
    def classify(request: ClassifyRequest) -> ClassifyResponse:
        labels = request.labels or NATURE_LABELS
        start = time.perf_counter()
        result = pipeline(request.text, labels, threshold=request.threshold)[0]
        elapsed = time.perf_counter() - start
        scores = {strip_label(item['label']): float(item['score']) for item in result}
        top = max(scores, key=scores.get)
        return ClassifyResponse(top=top, scores=scores, elapsed_ms=elapsed * 1000)

    return app


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--model-dir', required=True)
    parser.add_argument('--port', type=int, default=0)
    args = parser.parse_args()

    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(('127.0.0.1', args.port))
    sock.listen(128)
    port = sock.getsockname()[1]

    app = build_app(
        args.model_dir,
        lambda: print(json.dumps({'url': f'http://127.0.0.1:{port}'}), flush=True),
    )
    uvicorn.Server(uvicorn.Config(app, log_level='warning')).run(sockets=[sock])


if __name__ == '__main__':
    main()
