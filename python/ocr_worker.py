from __future__ import annotations

import argparse
import json
import os
import sys
import time
from dataclasses import dataclass
from pathlib import Path

# Some VPS CPUs crash Paddle/MKL-DNN with "Illegal instruction" when optimized
# kernels pick unsupported CPU instructions. Keep the worker conservative by
# default; deployments on modern CPUs can override these env vars.
os.environ.setdefault("FLAGS_use_mkldnn", "false")
os.environ.setdefault("FLAGS_cpu_math_library_num_threads", "1")
os.environ.setdefault("OMP_NUM_THREADS", "1")

import cv2
import numpy as np
from paddleocr import PaddleOCR


@dataclass(frozen=True)
class OCRBlock:
    text: str
    confidence: float
    bounding_box: list[tuple[float, float]]


@dataclass(frozen=True)
class ProcessedImage:
    name: str
    image: np.ndarray


class Preprocessor:
    def __init__(self, max_image_side: int) -> None:
        self.max_image_side = max_image_side

    def generate(self, image: np.ndarray) -> list[ProcessedImage]:
        base = self.resize(image)
        deskewed = self.deskew(base)
        perspective = self.correct_perspective(deskewed)
        candidates = [
            ProcessedImage("resized_oriented", base),
            ProcessedImage("deskewed", deskewed),
            ProcessedImage("perspective_corrected", perspective),
        ]

        for source_name, source in [("oriented", base), ("deskewed", deskewed), ("perspective", perspective)]:
            gray = self.gray(source)
            enhanced = self.clahe(gray)
            denoised = cv2.fastNlMeansDenoising(enhanced, None, h=10, templateWindowSize=7, searchWindowSize=21)
            sharpened = self.sharpen(denoised)
            candidates.extend(
                [
                    ProcessedImage(f"{source_name}_clahe", enhanced),
                    ProcessedImage(f"{source_name}_denoise_sharpen", sharpened),
                    ProcessedImage(f"{source_name}_adaptive_threshold", self.adaptive_threshold(sharpened)),
                    ProcessedImage(f"{source_name}_otsu_threshold", self.otsu(sharpened)),
                    ProcessedImage(f"{source_name}_morph_text_enhanced", self.morph(sharpened)),
                    ProcessedImage(f"{source_name}_plate_zoom", self.plate_zoom(source)),
                ]
            )
        return self.deduplicate(candidates)

    def resize(self, image: np.ndarray) -> np.ndarray:
        height, width = image.shape[:2]
        longest = max(height, width)
        if longest <= self.max_image_side:
            return image.copy()
        scale = self.max_image_side / float(longest)
        return cv2.resize(image, (int(width * scale), int(height * scale)), interpolation=cv2.INTER_AREA)

    @staticmethod
    def gray(image: np.ndarray) -> np.ndarray:
        if image.ndim == 2:
            return image
        return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    @staticmethod
    def clahe(gray: np.ndarray) -> np.ndarray:
        return cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)

    @staticmethod
    def sharpen(image: np.ndarray) -> np.ndarray:
        blurred = cv2.GaussianBlur(image, (0, 0), 1.0)
        return cv2.addWeighted(image, 1.5, blurred, -0.5, 0)

    @staticmethod
    def adaptive_threshold(image: np.ndarray) -> np.ndarray:
        return cv2.adaptiveThreshold(
            image, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11
        )

    def otsu(self, image: np.ndarray) -> np.ndarray:
        _, thresholded = cv2.threshold(image, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        return thresholded

    @staticmethod
    def morph(image: np.ndarray) -> np.ndarray:
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (2, 2))
        opened = cv2.morphologyEx(image, cv2.MORPH_OPEN, kernel)
        return cv2.morphologyEx(opened, cv2.MORPH_CLOSE, kernel)

    def deskew(self, image: np.ndarray) -> np.ndarray:
        gray = self.gray(image)
        binary = cv2.bitwise_not(self.otsu(gray))
        coords = np.column_stack(np.where(binary > 0))
        if len(coords) < 20:
            return image.copy()
        angle = cv2.minAreaRect(coords)[-1]
        angle = -(90 + angle) if angle < -45 else -angle
        if abs(angle) < 0.5 or abs(angle) > 20:
            return image.copy()
        height, width = image.shape[:2]
        matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1.0)
        return cv2.warpAffine(image, matrix, (width, height), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

    def correct_perspective(self, image: np.ndarray) -> np.ndarray:
        gray = self.gray(image)
        edged = cv2.Canny(cv2.GaussianBlur(gray, (5, 5), 0), 75, 200)
        contours, _ = cv2.findContours(edged, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
        for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:5]:
            perimeter = cv2.arcLength(contour, True)
            approx = cv2.approxPolyDP(contour, 0.02 * perimeter, True)
            if len(approx) == 4 and cv2.contourArea(approx) > image.shape[0] * image.shape[1] * 0.2:
                return self.four_point_transform(image, approx.reshape(4, 2))
        return image.copy()

    @staticmethod
    def four_point_transform(image: np.ndarray, points: np.ndarray) -> np.ndarray:
        rect = np.zeros((4, 2), dtype="float32")
        summed = points.sum(axis=1)
        diff = np.diff(points, axis=1)
        rect[0] = points[np.argmin(summed)]
        rect[2] = points[np.argmax(summed)]
        rect[1] = points[np.argmin(diff)]
        rect[3] = points[np.argmax(diff)]
        tl, tr, br, bl = rect
        max_width = max(int(np.linalg.norm(br - bl)), int(np.linalg.norm(tr - tl)), 1)
        max_height = max(int(np.linalg.norm(tr - br)), int(np.linalg.norm(tl - bl)), 1)
        destination = np.array(
            [[0, 0], [max_width - 1, 0], [max_width - 1, max_height - 1], [0, max_height - 1]],
            dtype="float32",
        )
        matrix = cv2.getPerspectiveTransform(rect, destination)
        return cv2.warpPerspective(image, matrix, (max_width, max_height))

    def plate_zoom(self, image: np.ndarray) -> np.ndarray:
        gray = self.gray(image)
        enhanced = self.clahe(gray)
        height, width = enhanced.shape[:2]
        if max(height, width) >= 1800:
            return enhanced
        scale = min(2.0, 1800 / max(height, width))
        return cv2.resize(enhanced, (int(width * scale), int(height * scale)), interpolation=cv2.INTER_CUBIC)

    @staticmethod
    def deduplicate(candidates: list[ProcessedImage]) -> list[ProcessedImage]:
        unique: list[ProcessedImage] = []
        seen: set[tuple[int, int, int]] = set()
        for candidate in candidates:
            fingerprint = (candidate.image.shape[0], candidate.image.shape[1], int(np.mean(candidate.image)))
            if fingerprint not in seen:
                seen.add(fingerprint)
                unique.append(candidate)
        return unique


class PaddleEngine:
    def __init__(self, languages: list[str], use_gpu: bool, det_db_box_thresh: float, det_db_unclip_ratio: float) -> None:
        self.engines: list[PaddleOCR] = []
        failures: list[str] = []
        for language in languages:
            try:
                self.engines.append(
                    PaddleOCR(
                        use_angle_cls=True,
                        lang=language,
                        show_log=False,
                        use_gpu=use_gpu,
                        det_db_box_thresh=det_db_box_thresh,
                        det_db_unclip_ratio=det_db_unclip_ratio,
                    )
                )
            except Exception as exc:
                failures.append(f"{language}: {exc}")
                print(f"Skipping PaddleOCR language '{language}': {exc}", file=sys.stderr, flush=True)
        if not self.engines:
            raise RuntimeError("No PaddleOCR engines could be initialized: " + "; ".join(failures))

    def recognize(self, image: np.ndarray) -> list[OCRBlock]:
        blocks: list[OCRBlock] = []
        seen: set[tuple[str, tuple[int, ...]]] = set()
        for engine in self.engines:
            raw = engine.ocr(image, cls=True)
            for item in self.flatten(raw):
                block = self.to_block(item)
                if block is None or not block.text.strip():
                    continue
                key = (block.text.strip().lower(), tuple(round(value / 10) for point in block.bounding_box for value in point))
                if key not in seen:
                    seen.add(key)
                    blocks.append(block)
        return blocks

    @staticmethod
    def flatten(raw: object) -> list[object]:
        if not raw:
            return []
        if isinstance(raw, list) and len(raw) == 1 and isinstance(raw[0], list):
            return raw[0]
        return raw if isinstance(raw, list) else []

    @staticmethod
    def to_block(item: object) -> OCRBlock | None:
        try:
            box = [(float(point[0]), float(point[1])) for point in item[0]]
            return OCRBlock(text=str(item[1][0]), confidence=float(item[1][1]), bounding_box=box)
        except (IndexError, TypeError, ValueError):
            return None


def score(blocks: list[OCRBlock]) -> float:
    if not blocks:
        return 0.0
    avg_conf = sum(block.confidence for block in blocks) / len(blocks)
    char_count = sum(len(block.text.strip()) for block in blocks)
    return (avg_conf * 0.70) + (min(char_count / 1000, 1.0) * 0.20) + (min(len(blocks) / 20, 1.0) * 0.10)


def center(block: OCRBlock) -> tuple[float, float]:
    xs = [point[0] for point in block.bounding_box]
    ys = [point[1] for point in block.bounding_box]
    return sum(xs) / len(xs), sum(ys) / len(ys)


def group_lines(blocks: list[OCRBlock]) -> list[list[OCRBlock]]:
    if not blocks:
        return []
    heights = [max(point[1] for point in block.bounding_box) - min(point[1] for point in block.bounding_box) for block in blocks]
    line_threshold = max(float(np.median(heights)) * 0.65, 8.0)
    lines: list[list[OCRBlock]] = []
    for block in sorted(blocks, key=lambda item: (center(item)[1], center(item)[0])):
        cy = center(block)[1]
        for line in lines:
            if abs(center(line[0])[1] - cy) <= line_threshold:
                line.append(block)
                break
        else:
            lines.append([block])
    return [sorted(line, key=lambda item: center(item)[0]) for line in lines]


def lines_to_text(lines: list[list[OCRBlock]]) -> str:
    if not lines:
        return ""
    blocks = [block for line in lines for block in line]
    heights = [max(point[1] for point in block.bounding_box) - min(point[1] for point in block.bounding_box) for block in blocks]
    paragraph_gap = max(float(np.median(heights)) * 1.8, 18.0)
    output: list[str] = []
    previous_y: float | None = None
    for line in lines:
        current_y = float(np.median([center(block)[1] for block in line]))
        if previous_y is not None and current_y - previous_y > paragraph_gap:
            output.append("")
        output.append(" ".join(block.text.strip() for block in line if block.text.strip()))
        previous_y = current_y
    return "\n".join(output)


def save_image(path: Path, image: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    success, encoded = cv2.imencode(path.suffix or ".png", image)
    if not success:
        raise RuntimeError(f"Could not encode image {path}")
    encoded.tofile(str(path))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", required=True)
    parser.add_argument("--request-id", required=True)
    parser.add_argument("--filename", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--langs", default="en,my")
    parser.add_argument("--use-gpu", action="store_true")
    parser.add_argument("--max-image-side", type=int, default=2200)
    parser.add_argument("--det-db-box-thresh", type=float, default=0.4)
    parser.add_argument("--det-db-unclip-ratio", type=float, default=1.8)
    args = parser.parse_args()

    start = time.perf_counter()
    image_path = Path(args.image)
    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    data = np.fromfile(str(image_path), dtype=np.uint8)
    image = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Input file is not a readable image.")

    languages = [lang.strip() for lang in args.langs.split(",") if lang.strip()]
    engine = PaddleEngine(languages, args.use_gpu, args.det_db_box_thresh, args.det_db_unclip_ratio)
    candidates = Preprocessor(args.max_image_side).generate(image)

    best_candidate = candidates[0]
    best_blocks: list[OCRBlock] = []
    best_score = -1.0
    for candidate in candidates:
        blocks = engine.recognize(candidate.image)
        candidate_score = score(blocks)
        if candidate_score > best_score:
            best_candidate = candidate
            best_blocks = blocks
            best_score = candidate_score

    lines = group_lines(best_blocks)
    ordered_blocks = [block for line in lines for block in line]
    text = lines_to_text(lines)

    processed_image_path = output_dir / f"processed_{best_candidate.name}.png"
    output_txt_path = output_dir / "output.txt"
    output_json_path = output_dir / "output.json"
    save_image(processed_image_path, best_candidate.image)

    avg_confidence = round(sum(block.confidence for block in ordered_blocks) / len(ordered_blocks), 4) if ordered_blocks else 0.0
    response = {
        "request_id": args.request_id,
        "filename": args.filename,
        "text": text,
        "confidence": avg_confidence,
        "bounding_boxes": [
            [[round(x, 2), round(y, 2)] for x, y in block.bounding_box] for block in ordered_blocks
        ],
        "lines": [
            {
                "text": block.text,
                "confidence": block.confidence,
                "bounding_box": [[round(x, 2), round(y, 2)] for x, y in block.bounding_box],
            }
            for block in ordered_blocks
        ],
        "best_preprocessing": best_candidate.name,
        "original_image_path": str(image_path),
        "processed_image_path": str(processed_image_path),
        "output_dir": str(output_dir),
        "output_txt_path": str(output_txt_path),
        "output_json_path": str(output_json_path),
        "processing_time_ms": int((time.perf_counter() - start) * 1000),
    }

    output_txt_path.write_text(text, encoding="utf-8")
    output_json_path.write_text(json.dumps(response, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(response, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"OCR worker failed: {exc}", file=sys.stderr, flush=True)
        raise
