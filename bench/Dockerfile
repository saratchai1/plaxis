# Use the numerical directory alone as the build context with this Dockerfile.
FROM python:3.12-slim
ENV OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
COPY requirements.txt /solver/
RUN python -m pip install --no-cache-dir -r /solver/requirements.txt
COPY --chmod=0644 inputs.json *.py /solver/
ENTRYPOINT ["python", "/solver/solve.py"]
