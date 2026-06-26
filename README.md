# OCR Project Node.js

Node.js FastAPI-style OCR service with Express. It keeps OCR accuracy high by using a Python PaddleOCR worker internally, so the API is Node.js while the recognition engine remains PaddleOCR.

Default port is configured in `.env`.

## Architecture

```text
Client
  -> Node.js Express API
  -> Multer upload validation
  -> Python PaddleOCR worker
  -> OpenCV preprocessing candidates
  -> Best OCR result selection
  -> output.txt, output.json, processed image
  -> JSON text response
```

## Requirements

- Node.js 20+
- Python 3.11+ or Python 3.12
- PaddleOCR Python dependencies

This project uses a local Python virtualenv for PaddleOCR:

```env
PYTHON_BIN=.venv/bin/python
```

## Install

```bash
cd /path/to/ocr_project_node_js
npm install
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements-python.txt
```

Make sure `.env` contains:

```env
PYTHON_BIN=.venv/bin/python
CLEANUP_OCR_FILES_AFTER_RESPONSE=true
LOG_TO_FILE=false
```

## Run

```bash
cd /path/to/ocr_project_node_js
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

Expected response:

```json
{
  "text": "YGN\n7C-4853"
}
```

## Endpoints

- `GET /health`
- `POST /ocr/image` with one multipart file field. Any field name is accepted.
- `POST /ocr/batch` with one or more multipart file fields. Any field name is accepted.

## n8n Example

Use an HTTP Request node:

- Method: `POST`
- URL: `http://YOUR_SERVER_IP:PORT/ocr/image`
- Send Body: enabled
- Body Content Type: `Form-Data`
- Add parameter type: `n8n Binary File`
- Field Name: any value is accepted, for example `data`
- Input Data Field Name: the binary property name from the previous node, often `data`

## Output Files

Each successful OCR request creates temporary artifacts while processing:

- `uploads/{request_id}/{filename}`
- `outputs/{request_id}/processed_*.png`
- `outputs/{request_id}/output.txt`
- `outputs/{request_id}/output.json`

By default, these per-request upload and output folders are deleted after the response to prevent storage growth:

```env
CLEANUP_OCR_FILES_AFTER_RESPONSE=true
```

Set it to `false` only when you need to inspect saved images and JSON output files.

OCR history is not stored. File logging is disabled by default:

```env
LOG_TO_FILE=false
```

Set it to `true` only when you want `logs/ocr-node.log` for troubleshooting.

## Docker

```bash
cd ocr_project_node_js
docker compose up --build
```

Then open:

```text
http://127.0.0.1:8001/health
```
