# syntax=docker/dockerfile:1.7
# Full-stack image: the React console (web/) served by the Flask inspector API (pyapp/).

FROM node:22-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npx vite build

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    STATIC_DIR=/app/static \
    PORT=8080

WORKDIR /app

RUN groupadd --system netscope && useradd --system --gid netscope --home /app netscope

COPY pyapp/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY pyapp ./pyapp
COPY --from=web /web/dist ./static

RUN chown -R netscope:netscope /app
USER netscope

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8080/api/health', timeout=3).status == 200 else 1)"

CMD ["gunicorn", "--chdir", "pyapp", "--bind", "0.0.0.0:8080", "--workers", "2", "--threads", "4", "--timeout", "60", "--access-logfile", "-", "--error-logfile", "-", "app:app"]
