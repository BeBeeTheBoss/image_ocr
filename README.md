# OCR Project Node.js

Node.js FastAPI-style OCR service with Express. It keeps OCR accuracy high by using a Python PaddleOCR worker internally, so the API is Node.js while the recognition engine remains PaddleOCR.

Default port: `8001`.

## Architecture

```text
Client
  -> Node.js Express API
  -> Multer upload validation
  -> Python PaddleOCR worker
  -> OpenCV preprocessing candidates
  -> Best OCR result selection
  -> output.txt, output.json, processed image
  -> JSON response
```

## Requirements

- Node.js 20+
- Python 3.11+ or Python 3.12
- PaddleOCR Python dependencies

This project defaults to using the already working Python virtualenv from the sibling Python project:

```env
PYTHON_BIN=../ocr_project/.venv/bin/python
```

That means it should run immediately on this machine after `npm install`.

## Install

```bash
cd ~/Desktop/Dev/ocr-api/ocr_project_node_js
npm install
```

If you want a separate Python environment for this Node project:

```bash
cd ~/Desktop/Dev/ocr-api/ocr_project_node_js
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-python.txt
```

Then edit `.env`:

```env
PYTHON_BIN=.venv/bin/python
```

## Run

```bash
cd ~/Desktop/Dev/ocr-api/ocr_project_node_js
npm start
```

Open:

```text
http://127.0.0.1:8001/health
```

## Test OCR

```bash
curl -X POST http://127.0.0.1:8001/ocr/image \
  -F "file=@/home/bebee/Desktop/Dev/ocr-api/car_plate.jpg"
```

Expected shape:

```json
{
  "text": "YGN\n7C-4853",
  "confidence": 0.99,
  "bounding_boxes": [],
  "lines": [],
  "best_preprocessing": "oriented_morph_text_enhanced"
}
```

## Endpoints

- `GET /health`
- `POST /ocr/image` with multipart field `file`
- `POST /ocr/batch` with multipart field `files`
- `GET /ocr/history?limit=20`

## Output Files

Each request saves:

- `uploads/{request_id}/{filename}`
- `outputs/{request_id}/processed_*.png`
- `outputs/{request_id}/output.txt`
- `outputs/{request_id}/output.json`

History is stored in:

```text
database/history.jsonl
```

## Docker

```bash
cd ocr_project_node_js
docker compose up --build
```

Then open:

```text
http://127.0.0.1:8001/health
```

