FROM node:20-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev

COPY requirements-python.txt ./
RUN python3 -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -r requirements-python.txt

COPY . .

ENV HOST=0.0.0.0 \
    PORT=8001 \
    PYTHON_BIN=.venv/bin/python

EXPOSE 8001
CMD ["npm", "start"]

