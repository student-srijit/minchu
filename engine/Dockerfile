FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY minchu ./minchu
EXPOSE 8000
CMD ["sh", "-c", "uvicorn minchu.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
