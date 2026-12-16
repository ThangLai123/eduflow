import React, { useState, useRef, useEffect } from 'react';
import {
  Camera,
  Upload,
  RotateCw,
  Trash2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Check,
  UserPlus,
  Sparkles,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  ShieldCheck,
  FileCheck2,
  TableProperties,
  Crop,
  Layers,
  HelpCircle,
  Clipboard,
  Monitor
} from 'lucide-react';
import type {
  StudentGradeRow,
  ImagePreviewRow,
  ImageItemStatus,
  ImageGradingMode,
  TestPaperItem,
  RoiBox,
  ScoreConfidence
} from '../types';
import { validateScore } from '../utils/gradeValidator';
import { normalizeVietnameseName } from '../utils/vietnameseSpeechParser';
import {
  parseOcrText,
  buildImagePreviewRows,
  rotateImageCanvas,
  type ParsedOcrTableResult
} from '../utils/ocrTableParser';
import {
  parseTestPaperText,
  checkDuplicateStudentsInBatch,
  cropImageCanvas,
  extractNameFromTestPaper,
  extractScoresFromTestPaper
} from '../utils/testPaperParser';
import {
  createRedInkMaskCanvas,
  findTeacherScoreBoxRegion,
  normalizeHandwrittenScore,
  loadImageElement,
  createCanvasFromImage,
  extractRoiDataUrl
} from '../utils/imageOcrProcessor';
import { readAnonymizedScores } from '../services/aiAuxiliaryService';

import {
  matchRecognizedStudent,
  type ClassStudentTarget
} from '../services/studentNameMatchingService';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

function serializeScoreCrop(source: CanvasImageSource, width: number, height: number): string {
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Không thể xử lý vùng ảnh điểm.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

interface ImageGradingPanelProps {
  rows: StudentGradeRow[];
  onApplyScores: (
    updates: { rowId: string; scoreRaw: string }[],
    newStudents?: { studentName: string; scoreRaw: string }[]
  ) => void;
  onClose?: () => void;
  linkedClassId?: string;
  className?: string;
}

interface TestPaperFile {
  id: string;
  name: string;
  imageSrc: string;
  rotation: number;
}

export const ImageGradingPanel: React.FC<ImageGradingPanelProps> = ({
  rows,
  onApplyScores,
  linkedClassId,
  className,
}) => {
  // Chế độ nhận diện trên Desktop: Quét bài kiểm tra (mặc định) HOẶC Quét bảng điểm
  const [mode, setMode] = useState<ImageGradingMode>('test_paper');
  const [useAiScoreCrop, setUseAiScoreCrop] = useState(false);

  // ==================== Trạng thái dùng chung trên Desktop ====================
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [progressMessage, setProgressMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const batchFileInputRef = useRef<HTMLInputElement>(null);
  const workerRef = useRef<any>(null);

  // Tự động làm mới khi đổi lớp để tránh gán nhầm kết quả lớp trước
  const prevClassIdRef = useRef(linkedClassId);
  useEffect(() => {
    if (prevClassIdRef.current !== linkedClassId) {
      prevClassIdRef.current = linkedClassId;
      setSheetPreviewRows([]);
      setTestPaperItems([]);
      setTestPaperFiles([]);
      setSheetImageSrc(null);
      setSheetParsedResult(null);
      setErrorMessage(null);
      setSuccessToast(null);
    }
  }, [linkedClassId]);

  // Giải phóng OCR Worker khi unmount
  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate().catch(() => {});
        workerRef.current = null;
      }
    };
  }, []);

  // ==================== CHẾ ĐỘ 1: Quét bài kiểm tra (Desktop) ====================
  const [testPaperFiles, setTestPaperFiles] = useState<TestPaperFile[]>([]);
  const [activePaperIndex, setActivePaperIndex] = useState<number>(0);
  const [testPaperItems, setTestPaperItems] = useState<TestPaperItem[]>([]);
  const [zoomLevelPaper, setZoomLevelPaper] = useState<number>(1);

  // Khoanh vùng ảnh (ROI Selection) bằng chuột
  const [roiBox, setRoiBox] = useState<RoiBox | null>(null);
  const [isDrawingRoi, setIsDrawingRoi] = useState<boolean>(false);
  const [roiStart, setRoiStart] = useState<{ natX: number; natY: number } | null>(null);
  const paperImageRef = useRef<HTMLImageElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);

  // ==================== CHẾ ĐỘ 2: Quét bảng điểm (Desktop) ====================
  const [sheetImageSrc, setSheetImageSrc] = useState<string | null>(null);
  const [sheetImageName, setSheetImageName] = useState<string>('');
  const [sheetRotation, setSheetRotation] = useState<number>(0);
  const [sheetZoom, setSheetZoom] = useState<number>(1);
  const [sheetParsedResult, setSheetParsedResult] = useState<ParsedOcrTableResult | null>(null);
  const [selectedColumnIndex, setSelectedColumnIndex] = useState<number>(0);
  const [sheetPreviewRows, setSheetPreviewRows] = useState<ImagePreviewRow[]>([]);

  // ==================== Helper: Khởi tạo OCR Worker Tesseract ====================
  const getOrCreateWorker = async (onProgress?: (msg: string, pct: number) => void) => {
    if (workerRef.current) return workerRef.current;

    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('vie', 1, {
      logger: (m) => {
        if (m.status === 'loading language traineddata') {
          const p = Math.round((m.progress || 0) * 100);
          onProgress?.(`Đang tải mô hình tiếng Việt (${p}%)...`, Math.round(p * 0.4));
        } else if (m.status === 'recognizing text') {
          const p = Math.round((m.progress || 0) * 100);
          onProgress?.(`Đang đọc ký tự (${p}%)...`, 40 + Math.round(p * 0.6));
        }
      }
    });
    workerRef.current = worker;
    return worker;
  };

  const terminateWorker = async () => {
    if (workerRef.current) {
      await workerRef.current.terminate();
      workerRef.current = null;
    }
  };

  // ==================== Xử lý tải ảnh đơn lẻ (Tải từ máy hoặc Dán Ctrl+V) ====================
  const handleUploadSingle = (file: File, customName?: string) => {
    if (file.size > MAX_FILE_SIZE) {
      setErrorMessage(`Dung lượng file (${(file.size / (1024 * 1024)).toFixed(1)}MB) vượt quá giới hạn 10MB.`);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const src = reader.result as string;
      const fileName = customName || file.name;

      if (mode === 'test_paper') {
        const newFile: TestPaperFile = {
          id: `paper-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: fileName,
          imageSrc: src,
          rotation: 0
        };
        setTestPaperFiles((prev) => {
          const next = [...prev, newFile];
          setActivePaperIndex(next.length - 1);
          return next;
        });
        setRoiBox(null);
      } else {
        setSheetImageSrc(src);
        setSheetImageName(fileName);
        setSheetRotation(0);
        setSheetParsedResult(null);
        setSheetPreviewRows([]);
      }
    };
    reader.readAsDataURL(file);
  };

  // ==================== Xử lý tải nhiều ảnh (Tải file hoặc Kéo thả File Explorer) ====================
  const handleMultipleFiles = (files: File[]) => {
    if (!files || files.length === 0) return;
    setErrorMessage(null);
    setSuccessToast(null);

    let countOver = 0;
    files.forEach((file) => {
      if (file.size > MAX_FILE_SIZE) {
        countOver++;
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const item: TestPaperFile = {
          id: `paper-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          name: file.name,
          imageSrc: reader.result as string,
          rotation: 0
        };
        if (mode === 'test_paper') {
          setTestPaperFiles((prev) => [...prev, item]);
        } else {
          setSheetImageSrc(reader.result as string);
          setSheetImageName(file.name);
          setSheetRotation(0);
          setSheetParsedResult(null);
          setSheetPreviewRows([]);
        }
      };
      reader.readAsDataURL(file);
    });

    if (countOver > 0) {
      setErrorMessage(`Có ${countOver} file vượt quá giới hạn 10MB và đã bị bỏ qua.`);
    }
  };

  // ==================== LẮNG NGHE DÁN ẢNH BẰNG CTRL + V TRÊN DESKTOP ====================
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement;
      // Không can thiệp nếu người dùng đang gõ văn bản trong input/textarea
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.indexOf('image') !== -1) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            const dateStr = new Date().toLocaleTimeString().replace(/:/g, '-');
            handleUploadSingle(file, `anh_dan_${dateStr}.png`);
            setSuccessToast('Đã dán ảnh thành công từ Clipboard (Ctrl + V)!');
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [mode, activePaperIndex]);

  // ==================== CHẾ ĐỘ 1: Xử lý OCR bài kiểm tra ====================
  // Helper: Xử lý OCR một bài kiểm tra với Computer Vision nhận diện mực đỏ & chữ viết tay
  const processSingleTestPaper = async (
    paper: TestPaperFile,
    worker: any,
    onProgress?: (msg: string, pct: number) => void
  ): Promise<TestPaperItem> => {
    // Tải ảnh vào Canvas (kèm góc xoay nếu có)
    onProgress?.('Đang tải và xử lý hình ảnh...', 25);
    const imgElem = await loadImageElement(paper.imageSrc);
    const canvas = createCanvasFromImage(imgElem, paper.rotation);

    // 3. Phân tích thị giác máy tính: Tìm kiếm cụm nét mực đỏ của giáo viên
    onProgress?.('Phân tích thị giác nét bút đỏ giáo viên...', 40);
    const redRegion = findTeacherScoreBoxRegion(canvas);
    let scoreCropDataUrl: string | undefined = undefined;
    let overrideScore: { scoreRaw: string; scoreNumeric?: number | null; confidence: ScoreConfidence; reason?: string } | undefined = undefined;
    let detectionSource: 'red_ink' | 'full_text' | 'vision_ai' = 'full_text';

    if (redRegion.found) {
      scoreCropDataUrl = extractRoiDataUrl(canvas, redRegion);

      // Tạo ảnh mặt nạ mực đỏ (tách rời chữ số khỏi khung đen và chữ in)
      const redMaskCanvas = createRedInkMaskCanvas(canvas, redRegion);
      const redMaskDataUrl = redMaskCanvas.toDataURL('image/png');

      onProgress?.('Đang đọc điểm số từ nét bút đỏ...', 60);
      const digitRes = await worker.recognize(redMaskDataUrl);
      const digitText = (digitRes.data.text || '').trim();

      const normalized = normalizeHandwrittenScore(digitText);
      if (normalized.numericVal !== null) {
        overrideScore = {
          scoreRaw: normalized.normalizedStr,
          scoreNumeric: normalized.numericVal,
          confidence: normalized.confidence,
          reason: normalized.reason
        };
        detectionSource = 'red_ink';
      }
      if (useAiScoreCrop && normalized.confidence !== 'confident') {
        setProgressMessage('Đang phân tích vùng điểm bằng AI...');
        try {
          const image = serializeScoreCrop(redMaskCanvas, redMaskCanvas.width, redMaskCanvas.height);
          const result = await readAnonymizedScores(image, 'single');
          const score = result.rows[0]?.score;
          if (typeof score === 'number') {
            overrideScore = { scoreRaw: String(score), scoreNumeric: score, confidence: 'needs_review' };
            detectionSource = 'vision_ai';
          }
        } catch (error) {
          setErrorMessage(error instanceof Error ? error.message : 'Không thể đọc vùng điểm bằng AI.');
        }
      }
    }

    // 4. Nhận diện toàn bài (ưu tiên lấy Họ và tên học sinh)
    onProgress?.('Đang đọc họ tên và thông tin bài thi...', 75);
    const fullRes = await worker.recognize(canvas.toDataURL('image/jpeg', 0.9));
    const rawText = fullRes.data.text || '';

    // Nếu chưa có ảnh crop điểm mực đỏ, cắt mặc định ô góc trên để giáo viên đối chiếu
    if (!scoreCropDataUrl) {
      const defaultScoreBox = {
        x: Math.round(canvas.width * 0.62),
        y: 0,
        width: Math.round(canvas.width * 0.38),
        height: Math.round(canvas.height * 0.28)
      };
      scoreCropDataUrl = extractRoiDataUrl(canvas, defaultScoreBox);
    }

    return parseTestPaperText(rawText, paper.id, paper.name, paper.imageSrc, rows, {
      scoreCropImageSrc: scoreCropDataUrl,
      detectionSource,
      overrideScore
    });
  };

  // ==================== CHẾ ĐỘ 1: Xử lý OCR bài kiểm tra ====================
  const handleScanSinglePaper = async (paperIdx: number) => {
    const paper = testPaperFiles[paperIdx];
    if (!paper) return;

    setIsProcessing(true);
    setProgress(0);
    setProgressMessage(`Đang nhận diện bài: ${paper.name}...`);
    setErrorMessage(null);
    setSuccessToast(null);

    try {
      const worker = await getOrCreateWorker((msg, pct) => {
        setProgressMessage(msg);
        setProgress(pct);
      });

      const item = await processSingleTestPaper(paper, worker, (msg, pct) => {
        setProgressMessage(msg);
        setProgress(pct);
      });

      setTestPaperItems((prev) => {
        const filtered = prev.filter((it) => it.fileId !== paper.id);
        const updated = [...filtered, item];
        return checkDuplicateStudentsInBatch(updated);
      });

      if (item.scoreConfidence === 'confident' && item.nameConfidence === 'confident' && item.status === 'valid') {
        setSuccessToast(`Đã nhận diện bài ${paper.name}: ${item.studentName} - Điểm: ${item.scoreRaw}`);
      } else {
        setSuccessToast(`Đã quét bài ${paper.name}: Cần kiểm tra Điểm hoặc Họ tên trước khi xác nhận.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi OCR';
      setErrorMessage(`Lỗi nhận diện bài kiểm tra: ${msg}`);
    } finally {
      setIsProcessing(false);
      setProgress(100);
      await terminateWorker();
    }
  };

  const handleScanBatchPapers = async () => {
    if (testPaperFiles.length === 0) return;

    setIsProcessing(true);
    setErrorMessage(null);
    setSuccessToast(null);

    const results: TestPaperItem[] = [];

    try {
      const worker = await getOrCreateWorker();

      for (let i = 0; i < testPaperFiles.length; i++) {
        const paper = testPaperFiles[i];
        const stepPct = Math.round(((i + 1) / testPaperFiles.length) * 100);
        setProgress(stepPct);
        setProgressMessage(`Đang xử lý bài ${i + 1} / ${testPaperFiles.length}: ${paper.name}...`);

        const item = await processSingleTestPaper(paper, worker, (msg) => {
          setProgressMessage(`Bài ${i + 1}/${testPaperFiles.length} (${paper.name}): ${msg}`);
        });
        results.push(item);
      }

      const checkedBatch = checkDuplicateStudentsInBatch(results);
      setTestPaperItems(checkedBatch);

      const confidentCount = checkedBatch.filter(
        (it) => (it.status === 'valid' || it.status === 'new_student') && it.scoreConfidence === 'confident'
      ).length;
      const reviewCount = checkedBatch.length - confidentCount;

      if (reviewCount > 0) {
        setSuccessToast(`Đã quét ${checkedBatch.length} bài (${confidentCount} bài rõ ràng, ${reviewCount} bài cần kiểm tra lại).`);
      } else {
        setSuccessToast(`Đã quét xong ${checkedBatch.length} bài kiểm tra (${confidentCount} bài hợp lệ sẵn sàng).`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi quét hàng loạt';
      setErrorMessage(`Lỗi quét hàng loạt: ${msg}`);
    } finally {
      setIsProcessing(false);
      setProgress(100);
      await terminateWorker();
    }
  };

  // Nhận diện lại vùng chọn (ROI)
  const handleScanRoi = async (targetType: 'all' | 'name' | 'score' = 'all') => {
    const currentPaper = testPaperFiles[activePaperIndex];
    if (!currentPaper || !roiBox) return;

    setIsProcessing(true);
    setProgressMessage('Đang xử lý vùng ảnh chọn...');
    setErrorMessage(null);

    try {
      const croppedImage = await cropImageCanvas(currentPaper.imageSrc, roiBox, currentPaper.rotation);
      const worker = await getOrCreateWorker();
      const res = await worker.recognize(croppedImage);
      const text = (res.data.text || '').trim();

      setTestPaperItems((prev) => {
        let currentItem = prev.find((it) => it.fileId === currentPaper.id);

        if (!currentItem) {
          currentItem = parseTestPaperText(text, currentPaper.id, currentPaper.name, currentPaper.imageSrc, rows);
        }

        let updatedName = currentItem.studentName;
        let updatedScore = currentItem.scoreRaw;
        let updatedConfidence: ScoreConfidence = currentItem.scoreConfidence || 'needs_review';
        let updatedReason = currentItem.scoreConfidenceReason || '';
        let updatedCrop = currentItem.scoreCropImageSrc;

        if (targetType === 'name' || targetType === 'all') {
          const nameRes = extractNameFromTestPaper(text, rows);
          if (nameRes.studentName) {
            updatedName = nameRes.studentName;
          } else if (text) {
            updatedName = text.replace(/^[-\s:;.]+/, '').replace(/[-\s:;.]+$/, '').trim();
          }
        }

        if (targetType === 'score' || targetType === 'all') {
          // Chuẩn hóa điểm bằng module chuyên biệt
          const normRes = normalizeHandwrittenScore(text);
          if (normRes.numericVal !== null) {
            updatedScore = normRes.normalizedStr;
            updatedConfidence = normRes.confidence;
            updatedReason = normRes.reason;
          } else {
            const scoreRes = extractScoresFromTestPaper(text);
            if (scoreRes.selectedScore) {
              updatedScore = scoreRes.selectedScore;
              updatedConfidence = scoreRes.confidence;
              updatedReason = scoreRes.reason;
            }
          }
          updatedCrop = croppedImage;
        }

        const valRes = validateScore(updatedScore);
        const normName = normalizeVietnameseName(updatedName);
        const matches = rows.filter((r) => normalizeVietnameseName(r.studentName) === normName);

        let nextStatus: ImageItemStatus = 'valid';
        let statusMessage = 'Hợp lệ';
        let targetRowId: string | null = null;
        let matchedStt: number | null = null;

        if (!updatedName) {
          nextStatus = 'unclear';
          statusMessage = 'Chưa có họ tên';
        } else if (!updatedScore || !valRes.isValid) {
          nextStatus = !valRes.isValid ? 'invalid_score' : 'missing_score';
          statusMessage = valRes.errorMessage || 'Thiếu điểm số';
        } else if (matches.length === 1) {
          const target = matches[0];
          targetRowId = target.id;
          matchedStt = rows.indexOf(target) + 1;
          const oldScore = target.scoreRaw.trim();
          const isDiff = oldScore !== '' && oldScore !== updatedScore;
          nextStatus = isDiff ? 'existing_score_diff' : 'valid';
          statusMessage = isDiff ? `Điểm cũ khác điểm mới: ${oldScore} → ${updatedScore}` : `Khớp STT ${matchedStt} - ${target.studentName}`;
        } else if (matches.length > 1) {
          nextStatus = 'duplicate_name';
          statusMessage = `Trùng họ tên (${matches.length} em) - Hãy chọn đúng em`;
        } else {
          nextStatus = 'new_student';
          statusMessage = 'Chưa có trong bảng (thêm dòng)';
        }

        const isSafe = (nextStatus === 'valid' || nextStatus === 'new_student') && updatedConfidence === 'confident';

        const newItem: TestPaperItem = {
          ...currentItem,
          targetRowId,
          matchedStt,
          studentName: updatedName,
          scoreRaw: updatedScore,
          scoreNumeric: valRes.numericValue,
          status: nextStatus,
          statusMessage,
          scoreConfidence: updatedConfidence,
          scoreConfidenceReason: updatedReason,
          scoreCropImageSrc: updatedCrop,
          detectionSource: 'manual_roi',
          selected: isSafe
        };

        const otherItems = prev.filter((it) => it.fileId !== currentPaper.id);
        return checkDuplicateStudentsInBatch([...otherItems, newItem]);
      });

      setSuccessToast(`Đã nhận diện vùng chọn: ${text}`);
      setRoiBox(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi OCR vùng chọn';
      setErrorMessage(`Lỗi OCR vùng chọn: ${msg}`);
    } finally {
      setIsProcessing(false);
      await terminateWorker();
    }
  };

  // Kéo chuột vẽ ROI trên ảnh Desktop
  const handleMouseDownImage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!paperImageRef.current) return;
    const rect = paperImageRef.current.getBoundingClientRect();

    const startX = e.clientX - rect.left;
    const startY = e.clientY - rect.top;

    if (startX < 0 || startY < 0 || startX > rect.width || startY > rect.height) return;

    const natW = paperImageRef.current.naturalWidth || 1;
    const natH = paperImageRef.current.naturalHeight || 1;

    const natX = (startX / rect.width) * natW;
    const natY = (startY / rect.height) * natH;

    setIsDrawingRoi(true);
    setRoiStart({ natX, natY });
    setRoiBox(null);
  };

  const handleMouseMoveImage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawingRoi || !roiStart || !paperImageRef.current) return;
    const rect = paperImageRef.current.getBoundingClientRect();

    const currentX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const currentY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    const natW = paperImageRef.current.naturalWidth || 1;
    const natH = paperImageRef.current.naturalHeight || 1;

    const curNatX = (currentX / rect.width) * natW;
    const curNatY = (currentY / rect.height) * natH;

    const x = Math.min(roiStart.natX, curNatX);
    const y = Math.min(roiStart.natY, curNatY);
    const width = Math.abs(curNatX - roiStart.natX);
    const height = Math.abs(curNatY - roiStart.natY);

    if (width > 5 && height > 5) {
      setRoiBox({
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height)
      });
    }
  };

  const handleMouseUpImage = () => {
    setIsDrawingRoi(false);
    setRoiStart(null);
  };

  // Xử lý cảm ứng trên điện thoại / tablet vẽ ROI
  const handleTouchStartImage = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!paperImageRef.current || e.touches.length === 0) return;
    const touch = e.touches[0];
    const rect = paperImageRef.current.getBoundingClientRect();

    const startX = touch.clientX - rect.left;
    const startY = touch.clientY - rect.top;

    if (startX < 0 || startY < 0 || startX > rect.width || startY > rect.height) return;

    const natW = paperImageRef.current.naturalWidth || 1;
    const natH = paperImageRef.current.naturalHeight || 1;

    const natX = (startX / rect.width) * natW;
    const natY = (startY / rect.height) * natH;

    setIsDrawingRoi(true);
    setRoiStart({ natX, natY });
    setRoiBox(null);
  };

  const handleTouchMoveImage = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isDrawingRoi || !roiStart || !paperImageRef.current || e.touches.length === 0) return;
    const touch = e.touches[0];
    const rect = paperImageRef.current.getBoundingClientRect();

    const currentX = Math.max(0, Math.min(rect.width, touch.clientX - rect.left));
    const currentY = Math.max(0, Math.min(rect.height, touch.clientY - rect.top));

    const natW = paperImageRef.current.naturalWidth || 1;
    const natH = paperImageRef.current.naturalHeight || 1;

    const curNatX = (currentX / rect.width) * natW;
    const curNatY = (currentY / rect.height) * natH;

    const x = Math.min(roiStart.natX, curNatX);
    const y = Math.min(roiStart.natY, curNatY);
    const width = Math.abs(curNatX - roiStart.natX);
    const height = Math.abs(curNatY - roiStart.natY);

    if (width > 5 && height > 5) {
      setRoiBox({
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height)
      });
    }
  };

  const handleTouchEndImage = () => {
    setIsDrawingRoi(false);
    setRoiStart(null);
  };

  const handleRotateCurrentPaper = (deg: number) => {
    setTestPaperFiles((prev) =>
      prev.map((p, idx) => (idx === activePaperIndex ? { ...p, rotation: (p.rotation + deg) % 360 } : p))
    );
  };

  const handleDeleteCurrentPaper = (idx: number) => {
    const fileToDelete = testPaperFiles[idx];
    setTestPaperFiles((prev) => prev.filter((_, i) => i !== idx));
    if (fileToDelete) {
      setTestPaperItems((prev) => prev.filter((it) => it.fileId !== fileToDelete.id));
    }
    setActivePaperIndex((prev) => Math.max(0, prev - 1));
    setRoiBox(null);
  };

  // Gán trực tiếp học sinh từ danh sách lớp vào bài kiểm tra
  const handleAssignStudentToPaper = (itemId: string, student: StudentGradeRow) => {
    setTestPaperItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const matchedStt = rows.indexOf(student) + 1;
        const oldScore = student.scoreRaw.trim();
        const valRes = validateScore(it.scoreRaw);
        const isDiff = oldScore !== '' && oldScore !== it.scoreRaw;

        let nextStatus: ImageItemStatus = 'valid';
        let statusMsg = `Khớp STT ${matchedStt} - ${student.studentName}`;
        if (!it.scoreRaw || !valRes.isValid) {
          nextStatus = !valRes.isValid ? 'invalid_score' : 'missing_score';
          statusMsg = valRes.errorMessage || 'Thiếu điểm số';
        } else if (isDiff) {
          nextStatus = 'existing_score_diff';
          statusMsg = `Điểm cũ khác điểm mới: ${oldScore} → ${it.scoreRaw} (cần xác nhận ghi đè)`;
        }

        const isSafe = nextStatus === 'valid' && it.scoreConfidence === 'confident';

        return {
          ...it,
          studentName: student.studentName,
          targetRowId: student.id,
          matchedStt,
          nameConfidence: 'confident',
          status: nextStatus,
          statusMessage: statusMsg,
          selected: isSafe
        };
      })
    );
  };

  // Cập nhật điểm thủ công từ input
  const handleUpdateItemScore = (itemId: string, newScoreRaw: string) => {
    setTestPaperItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        const valRes = validateScore(newScoreRaw);
        let nextStatus = it.status;
        let nextMsg = it.statusMessage;
        let isConf: ScoreConfidence = it.scoreConfidence || 'confident';

        if (valRes.isValid) {
          isConf = 'confident';
          if (it.targetRowId) {
            const target = rows.find((r) => r.id === it.targetRowId);
            const oldScore = target ? target.scoreRaw.trim() : '';
            const isDiff = oldScore !== '' && oldScore !== newScoreRaw;
            nextStatus = isDiff ? 'existing_score_diff' : 'valid';
            nextMsg = isDiff ? `Điểm cũ khác điểm mới: ${oldScore} → ${newScoreRaw}` : `Khớp STT ${it.matchedStt} - ${it.studentName}`;
          } else if (it.studentName.trim()) {
            nextStatus = 'new_student';
            nextMsg = 'Chưa có trong bảng (thêm dòng)';
          }
        } else {
          nextStatus = 'invalid_score';
          nextMsg = valRes.errorMessage || 'Điểm không hợp lệ';
          isConf = 'unreadable';
        }

        return {
          ...it,
          scoreRaw: newScoreRaw,
          scoreNumeric: valRes.numericValue,
          scoreConfidence: isConf,
          scoreConfidenceReason: 'Giáo viên chỉnh sửa thủ công',
          status: nextStatus,
          statusMessage: nextMsg,
          selected: nextStatus === 'valid' || nextStatus === 'new_student'
        };
      })
    );
  };

  // Cập nhật tên thủ công từ input
  const handleUpdateItemName = (itemId: string, newName: string) => {
    setTestPaperItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;

        let targetRowId: string | null = null;
        let matchedStt: number | null = null;
        let nextStatus: ImageItemStatus = it.status;
        let nextMsg = it.statusMessage;
        let candidates = it.candidates;

        if (!newName.trim()) {
          nextStatus = 'unclear';
          nextMsg = 'Chưa nhận diện được họ tên học sinh';
        } else {
          const validRoster = rows.filter((r) => r.studentName.trim() !== '');
          if (validRoster.length > 0) {
            const classTargets: ClassStudentTarget[] = validRoster.map((r) => ({
              id: r.id,
              studentId: r.studentId,
              stt: r.stt || rows.indexOf(r) + 1,
              name: r.studentName,
              dob: r.dob,
              gender: r.gender,
              currentScore: r.scoreRaw
            }));

            const matchRes = matchRecognizedStudent(newName, it.scoreRaw, classTargets, 'ocr');
            if (matchRes.status === 'exact_match') {
              const target = matchRes.matchedStudent!;
              targetRowId = target.id;
              matchedStt = target.stt;
              const isDiff = matchRes.hasExistingScoreDiff;
              nextStatus = isDiff ? 'existing_score_diff' : 'valid';
              nextMsg = matchRes.statusMessage;
              candidates = undefined;
            } else if (matchRes.status === 'duplicate_name') {
              nextStatus = 'duplicate_name';
              nextMsg = matchRes.statusMessage;
              candidates = matchRes.candidates.map((c) => ({
                rowId: c.id,
                stt: c.stt,
                studentName: c.studentName,
                oldScoreRaw: c.oldScoreRaw || '',
                dob: c.dob,
                studentId: c.studentId
              }));
            } else if (matchRes.status === 'approximate_match') {
              nextStatus = 'approximate_match';
              nextMsg = matchRes.statusMessage;
              candidates = matchRes.candidates.map((c) => ({
                rowId: c.id,
                stt: c.stt,
                studentName: c.studentName,
                oldScoreRaw: c.oldScoreRaw || '',
                dob: c.dob,
                studentId: c.studentId,
                matchScore: c.matchScore,
                reason: c.reason
              }));
            } else {
              nextStatus = 'not_found';
              nextMsg = matchRes.statusMessage;
              candidates = undefined;
            }
          } else {
            nextStatus = 'new_student';
            nextMsg = 'Chưa có trong bảng (thêm dòng)';
          }
        }

        const isSafe =
          (nextStatus === 'valid' || nextStatus === 'new_student') &&
          it.scoreConfidence === 'confident' &&
          newName.trim() !== '';

        return {
          ...it,
          studentName: newName,
          targetRowId,
          matchedStt,
          status: nextStatus,
          statusMessage: nextMsg,
          candidates,
          nameConfidence: newName.trim() ? 'confident' : 'unreadable',
          selected: isSafe
        };
      })
    );
  };

  // Chọn học sinh cụ thể khi bị trùng tên hoặc chọn từ gợi ý trong bảng điểm OCR
  const handleSelectCandidateInSheet = (previewId: string, candidateRowId: string) => {
    setSheetPreviewRows((prev) =>
      prev.map((row) => {
        if (row.id !== previewId) return row;
        const target = rows.find((r) => r.id === candidateRowId);
        if (!target) return row;

        const stt = target.stt || rows.indexOf(target) + 1;
        const oldScore = target.scoreRaw.trim();
        const isDiff = oldScore !== '' && oldScore !== row.newScoreRaw;

        return {
          ...row,
          targetRowId: target.id,
          matchedStt: stt,
          studentName: target.studentName,
          oldScoreRaw: oldScore,
          status: isDiff ? 'existing_score_diff' : 'valid',
          statusMessage: isDiff
            ? `Điểm cũ khác điểm mới: ${oldScore} → ${row.newScoreRaw}`
            : `Đã chọn STT ${stt} - ${target.studentName}`,
          selected: true
        };
      })
    );
  };

  const handlePickCandidateScore = (paperId: string, scoreVal: string) => {
    setTestPaperItems((prev) =>
      prev.map((it) => {
        if (it.id !== paperId) return it;

        const valRes = validateScore(scoreVal);
        const isDiff = it.targetRowId && it.scoreRaw && it.scoreRaw !== scoreVal;
        const nextStatus = valRes.isValid ? (isDiff ? 'existing_score_diff' : 'valid') : 'invalid_score';

        return {
          ...it,
          scoreRaw: scoreVal,
          scoreNumeric: valRes.numericValue,
          scoreConfidence: 'confident',
          scoreConfidenceReason: `Đã chọn điểm: ${scoreVal}`,
          status: nextStatus,
          statusMessage: valRes.isValid ? `Đã chọn điểm: ${scoreVal}` : valRes.errorMessage || 'Điểm không hợp lệ',
          selected: nextStatus === 'valid'
        };
      })
    );
  };

  // ==================== CHẾ ĐỘ 2: Quét bảng điểm (Desktop) ====================
  const handleRunOcrSheet = async () => {
    if (!sheetImageSrc) return;

    setIsProcessing(true);
    setProgress(0);
    setProgressMessage('Đang nhận diện bảng điểm...');
    setErrorMessage(null);
    setSuccessToast(null);

    try {
      let processImage = sheetImageSrc;
      if (sheetRotation !== 0) {
        processImage = await rotateImageCanvas(sheetImageSrc, sheetRotation);
      }

      const worker = await getOrCreateWorker((msg, pct) => {
        setProgressMessage(msg);
        setProgress(pct);
      });

      const ocrResult = await worker.recognize(processImage);
      const rawText = ocrResult.data.text || '';

      const tableData = parseOcrText(rawText);
      setSheetParsedResult(tableData);
      setSelectedColumnIndex(0);

      const preview = buildImagePreviewRows(tableData, rows, 0);
      setSheetPreviewRows(preview);

      if (preview.length === 0) {
        setErrorMessage('Không tìm thấy dòng học sinh hoặc điểm số nào trong bảng điểm.');
      } else {
        const validCount = preview.filter((r) => r.selected).length;
        setSuccessToast(`Đã nhận diện thành công ${preview.length} dòng dữ liệu (${validCount} dòng hợp lệ).`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi OCR bảng điểm';
      setErrorMessage(`Lỗi OCR bảng điểm: ${msg}`);
    } finally {
      setIsProcessing(false);
      setProgress(100);
      await terminateWorker();
    }
  };

  // ==================== Xác nhận nạp vào bảng điểm chính ====================
  const handleAiSheetColumn = async (file: File) => {
    if (isProcessing || !sheetParsedResult) return;
    const localResult = sheetParsedResult;
    setIsProcessing(true);
    setProgressMessage('Đang đọc cột điểm ẩn danh bằng AI...');
    setErrorMessage(null);
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(url);
      const image = serializeScoreCrop(img, img.naturalWidth, img.naturalHeight);
      const result = await readAnonymizedScores(image, 'table');
      const scores = new Map(result.rows.filter((row) => row.state === 'read').map((row) => [row.ordinal, row.score]));
      const counts = new Map<number, number>();
      for (const item of localResult.items) {
        if (item.stt !== null) counts.set(item.stt, (counts.get(item.stt) ?? 0) + 1);
      }
      const accepted = new Set<string>();
      const items = localResult.items.map((item) => {
        if (item.stt === null || counts.get(item.stt) !== 1) return item;
        const score = scores.get(item.stt);
        if (typeof score !== 'number') return item;
        const columns = Array.from({ length: Math.max(item.scores.length, selectedColumnIndex + 1) }, (_, i) => item.scores[i] ?? '');
        columns[selectedColumnIndex] = String(score);
        accepted.add(item.id);
        return { ...item, scores: columns, hasScore: true };
      });
      if (!accepted.size) {
        setErrorMessage('Không có điểm AI nào khớp một số thứ tự duy nhất từ OCR trên thiết bị.');
        return;
      }
      const updated = { ...localResult, items };
      setSheetParsedResult(updated);
      setSheetPreviewRows(buildImagePreviewRows(updated, rows, selectedColumnIndex).map((item) => ({ ...item, selected: false })));
      setSuccessToast('Hãy đối chiếu và chọn các dòng điểm đã kiểm tra trước khi nhập.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Không thể đọc cột điểm bằng AI.');
    } finally {
      URL.revokeObjectURL(url);
      setIsProcessing(false);
    }
  };

  const handleConfirmApply = () => {
    let updateRows: { rowId: string; scoreRaw: string }[] = [];
    let newStudentRows: { studentName: string; scoreRaw: string }[] = [];

    if (mode === 'test_paper') {
      const validSelected = testPaperItems.filter(
        (it) =>
          it.selected &&
          it.scoreNumeric !== null &&
          it.status !== 'invalid_score' &&
          it.status !== 'duplicate_name' &&
          it.status !== 'approximate_match' &&
          it.status !== 'not_found' &&
          it.studentName.trim() !== ''
      );

      if (validSelected.length === 0) {
        setErrorMessage('Không có bài kiểm tra hợp lệ nào được chọn để cập nhật. Vui lòng chọn học sinh nếu bị trùng tên hoặc có gợi ý.');
        return;
      }

      updateRows = validSelected
        .filter((it) => it.targetRowId !== null)
        .map((it) => ({ rowId: it.targetRowId as string, scoreRaw: it.scoreRaw }));

      newStudentRows = validSelected
        .filter((it) => it.targetRowId === null && it.status === 'new_student')
        .map((it) => ({ studentName: it.studentName.trim(), scoreRaw: it.scoreRaw }));
    } else {
      const validSelected = sheetPreviewRows.filter(
        (r) =>
          r.selected &&
          r.scoreNumeric !== null &&
          r.status !== 'invalid_score' &&
          r.status !== 'duplicate_name' &&
          r.status !== 'approximate_match' &&
          r.status !== 'not_found' &&
          r.studentName.trim() !== ''
      );

      if (validSelected.length === 0) {
        setErrorMessage('Không có dòng hợp lệ nào được chọn để cập nhật. Vui lòng chọn học sinh nếu bị trùng tên hoặc có gợi ý.');
        return;
      }

      updateRows = validSelected
        .filter((r) => r.targetRowId !== null)
        .map((r) => ({ rowId: r.targetRowId as string, scoreRaw: r.newScoreRaw }));

      newStudentRows = validSelected
        .filter((r) => r.targetRowId === null && r.status === 'new_student')
        .map((r) => ({ studentName: r.studentName.trim(), scoreRaw: r.newScoreRaw }));
    }

    onApplyScores(updateRows, newStudentRows);

    setSuccessToast(
      `Đã cập nhật thành công ${updateRows.length} học sinh và thêm mới ${newStudentRows.length} học sinh vào bảng điểm chính!`
    );
  };

  const currentPaper = testPaperFiles[activePaperIndex];
  const currentItem = testPaperItems.find((it) => currentPaper && it.fileId === currentPaper.id);
  const selectedTestCount = testPaperItems.filter((it) => it.selected).length;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
          handleMultipleFiles(Array.from(files));
          setSuccessToast(`Đã nhận ${files.length} file kéo thả từ File Explorer.`);
        }
      }}
      className={`rounded-card border transition-colors bg-surface p-4 shadow-subtle space-y-4 ${
        isDraggingOver ? 'border-primary ring-2 ring-primary/20 bg-primary-light/10' : 'border-border'
      }`}
    >
      {/* 1. Header Desktop & Bộ chuyển đổi 2 chế độ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 border-b border-border pb-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary-light text-primary">
              <Monitor className="h-4 w-4" />
            </div>
            <h2 className="text-xs sm:text-sm font-bold text-textPrimary tracking-tight">
              Nhập điểm bằng hình ảnh (OCR)
            </h2>
            <span className="inline-flex items-center gap-1 rounded bg-blue-100 text-blue-800 px-1.5 py-0.5 text-3xs sm:text-2xs font-semibold">
              <ShieldCheck className="h-3 w-3 text-blue-600" />
              Tại thiết bị
            </span>
            {className && (
              <span className="inline-flex items-center gap-1 rounded bg-primary-light text-primary border border-primary/20 px-1.5 py-0.5 text-3xs sm:text-2xs font-semibold">
                Lớp: {className}
              </span>
            )}
          </div>
          <p className="text-[11px] text-textSecondary mt-0.5">
            OCR hỗ trợ đọc tên & điểm số từ ảnh bài thi. Giáo viên kiểm tra và xác nhận trước khi áp dụng vào bảng điểm.
          </p>
          {mode === 'test_paper' && (
            <label className="mt-2 flex items-center gap-2 text-xs text-textSecondary">
              <input type="checkbox" checked={useAiScoreCrop} disabled={isProcessing} onChange={(event) => setUseAiScoreCrop(event.target.checked)} />
              Dùng AI cho vùng điểm mực đỏ khó đọc. Họ tên được nhận diện trên thiết bị.
            </label>
          )}
        </div>

        {/* Chuyển đổi 2 chế độ */}
        <div className="inline-flex rounded-lg border border-border bg-slate-100 p-0.5 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setMode('test_paper')}
            className={`flex-1 sm:flex-initial flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 text-xs font-semibold transition ${
              mode === 'test_paper' ? 'bg-white text-primary shadow-2xs font-bold' : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>Quét bài kiểm tra</span>
            <span className="rounded bg-emerald-100 text-emerald-800 px-1 py-0.2 text-[9px] font-bold">Mới</span>
          </button>

          <button
            type="button"
            onClick={() => setMode('grade_sheet')}
            className={`flex-1 sm:flex-initial flex h-7 items-center justify-center gap-1.5 rounded-md px-2.5 sm:px-3 text-xs font-semibold transition ${
              mode === 'grade_sheet' ? 'bg-white text-primary shadow-2xs font-bold' : 'text-textSecondary hover:text-textPrimary'
            }`}
          >
            <TableProperties className="h-3.5 w-3.5" />
            <span>Quét bảng điểm</span>
          </button>
        </div>
      </div>

      {/* Thông báo lỗi / thành công */}
      {errorMessage && (
        <div className="rounded-md border border-rose-200 bg-rose-50/80 p-2.5 text-xs text-rose-800 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <div className="flex-1">{errorMessage}</div>
          <button type="button" onClick={() => setErrorMessage(null)} className="text-rose-500 hover:text-rose-700 text-xs font-bold">
            ×
          </button>
        </div>
      )}

      {successToast && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50/80 p-2.5 text-xs text-emerald-800 flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <div className="flex-1">{successToast}</div>
          <button type="button" onClick={() => setSuccessToast(null)} className="text-emerald-500 hover:text-emerald-700 text-xs font-bold">
            ×
          </button>
        </div>
      )}

      {/* ========================================================
          CHẾ ĐỘ 1: QUÉT BÀI KIỂM TRA (TỐI ƯU DESKTOP 2 CỘT 45% / 55%)
         ======================================================== */}
      {mode === 'test_paper' && (
        <div className="space-y-3">
          {/* Thanh thao tác Desktop */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-lg border border-border text-xs">
            <input
              type="file"
              ref={fileInputRef}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadSingle(f);
                e.target.value = '';
              }}
              accept="image/*,image/jpeg,image/png,image/webp,image/jpg"
              className="hidden"
            />
            <input
              type="file"
              ref={cameraInputRef}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadSingle(f);
                e.target.value = '';
              }}
              accept="image/*"
              capture="environment"
              className="hidden"
            />
            <input
              type="file"
              ref={batchFileInputRef}
              onChange={(e) => {
                if (e.target.files) handleMultipleFiles(Array.from(e.target.files));
                e.target.value = '';
              }}
              multiple
              accept="image/*,image/jpeg,image/png,image/webp,image/jpg"
              className="hidden"
            />

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={isProcessing}
                className="sm:hidden flex-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-primary text-white px-3 text-xs font-bold shadow-xs active:scale-95 transition disabled:opacity-50"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span>Chụp ảnh</span>
              </button>

              <button
                type="button"
                onClick={() => batchFileInputRef.current?.click()}
                disabled={isProcessing}
                className="flex-1 sm:flex-initial inline-flex min-h-[44px] sm:min-h-0 sm:h-8 items-center justify-center gap-1.5 rounded-lg sm:rounded-md border border-border bg-white px-3 text-xs font-medium text-textPrimary hover:bg-slate-50 transition shadow-2xs disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5 text-primary" />
                <span className="hidden sm:inline">Tải ảnh từ máy tính (chọn 1 hoặc nhiều)</span>
                <span className="sm:hidden">Chọn từ thư viện</span>
              </button>

              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-50/80 border border-blue-200 text-primary text-2xs font-semibold">
                <Clipboard className="h-3 w-3" />
                Dán ảnh: <strong>Ctrl + V</strong> (sau Win + Shift + S)
              </span>
            </div>

            {testPaperFiles.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleScanSinglePaper(activePaperIndex)}
                  disabled={isProcessing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-primary text-primary bg-white px-3 text-xs font-semibold hover:bg-primary-light/20 transition shadow-2xs disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Nhận diện bài này</span>
                </button>

                <button
                  type="button"
                  onClick={handleScanBatchPapers}
                  disabled={isProcessing}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-xs font-semibold text-white hover:bg-primary-hover transition shadow-2xs disabled:opacity-50"
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Đang nhận diện...</span>
                    </>
                  ) : (
                    <>
                      <Layers className="h-3.5 w-3.5" />
                      <span>Nhận diện tất cả ({testPaperFiles.length} bài)</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Dải danh sách bài kiểm tra (Thumbnail list) nhỏ gọn trên Desktop */}
          {testPaperFiles.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 border-b border-border text-2xs">
              <span className="font-semibold text-textSecondary shrink-0">Danh sách bài ({testPaperFiles.length}):</span>
              {testPaperFiles.map((paper, idx) => {
                const item = testPaperItems.find((it) => it.fileId === paper.id);
                const hasScore = item && item.scoreRaw;
                const isDup = item?.isDuplicateInBatch;

                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => {
                      setActivePaperIndex(idx);
                      setRoiBox(null);
                    }}
                    className={`relative flex items-center gap-1 px-2 py-0.5 rounded border shrink-0 transition ${
                      idx === activePaperIndex
                        ? 'border-primary bg-primary-light/40 text-primary font-bold shadow-2xs'
                        : isDup
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : hasScore
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-border bg-white text-textSecondary hover:bg-slate-50'
                    }`}
                  >
                    <span>Bài {idx + 1}</span>
                    {hasScore && <span className="font-mono font-bold text-emerald-700">({item.scoreRaw}đ)</span>}
                    {isDup && <span className="text-[10px] text-amber-700 font-bold" title="Trùng học sinh">!</span>}
                  </button>
                );
              })}
            </div>
          )}

          {/* Vùng Dropzone Desktop khi chưa có file nào */}
          {testPaperFiles.length === 0 && (
            <div
              onClick={() => batchFileInputRef.current?.click()}
              className="cursor-pointer border-2 border-dashed border-border rounded-xl p-8 text-center hover:border-primary/60 hover:bg-primary-light/10 transition-colors"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-light/40 text-primary mb-3">
                <Upload className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold text-textPrimary">Kéo thả ảnh bài kiểm tra vào đây hoặc bấm để chọn file</h3>
              <p className="text-2xs text-textSecondary mt-1 max-w-lg mx-auto">
                Hỗ trợ tải 1 hoặc nhiều ảnh bài kiểm tra (JPG, PNG, WEBP). Giáo viên có thể chụp màn hình bằng <strong>Win + Shift + S</strong> rồi nhấn <strong>Ctrl + V</strong> để dán trực tiếp.
              </p>
              <div className="mt-4 inline-flex items-center gap-2 rounded-md bg-white border border-border px-3 py-1.5 text-xs font-semibold text-textPrimary shadow-2xs">
                <Upload className="h-3.5 w-3.5 text-primary" />
                <span>Chọn ảnh từ máy tính</span>
              </div>
            </div>
          )}

          {/* BỐ CỤC 2 CỘT DESKTOP: BÊN TRÁI 45% (ẢNH BÀI THI) & BÊN PHẢI 55% (KẾT QUẢ & BẢNG) */}
          {currentPaper && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* CỘT TRÁI (KHOẢNG 45%): Ảnh bài kiểm tra & hộp khoanh vùng ROI */}
              <div className="lg:col-span-5 flex flex-col space-y-2">
                <div className="flex items-center justify-between text-2xs text-textSecondary border-b border-border/80 pb-1.5">
                  <span className="font-semibold truncate max-w-[200px]" title={currentPaper.name}>
                    Bài {activePaperIndex + 1}/{testPaperFiles.length}: {currentPaper.name}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleRotateCurrentPaper(90)}
                      className="rounded p-1 text-textSecondary hover:text-primary hover:bg-primary-light/30 transition"
                      title="Xoay 90°"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomLevelPaper((z) => Math.min(2.5, z + 0.25))}
                      className="rounded p-1 text-textSecondary hover:text-primary hover:bg-primary-light/30 transition"
                      title="Phóng to"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomLevelPaper((z) => Math.max(0.5, z - 0.25))}
                      className="rounded p-1 text-textSecondary hover:text-primary hover:bg-primary-light/30 transition"
                      title="Thu nhỏ"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCurrentPaper(activePaperIndex)}
                      className="rounded p-1 text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition"
                      title="Xóa bài này"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Hướng dẫn khoanh vùng bằng chuột */}
                <div className="flex items-center justify-between text-2xs bg-blue-50/70 border border-blue-200 px-2 py-1 rounded text-primary-dark">
                  <span className="flex items-center gap-1">
                    <Crop className="h-3 w-3 text-primary shrink-0" />
                    Kéo chuột trên ảnh để khoanh vùng Tên hoặc Điểm cần đọc lại
                  </span>
                  {roiBox && (
                    <button type="button" onClick={() => setRoiBox(null)} className="text-primary hover:underline font-bold">
                      Hủy vùng
                    </button>
                  )}
                </div>

                {/* Khung hiển thị ảnh có chiều cao tối ưu cho Mobile / Laptop / Desktop */}
                <div
                  ref={imageContainerRef}
                  onMouseDown={handleMouseDownImage}
                  onMouseMove={handleMouseMoveImage}
                  onMouseUp={handleMouseUpImage}
                  onTouchStart={handleTouchStartImage}
                  onTouchMove={handleTouchMoveImage}
                  onTouchEnd={handleTouchEndImage}
                  className="relative border border-border rounded-lg bg-slate-900/5 h-[280px] sm:h-[340px] xl:h-[400px] flex items-center justify-center overflow-auto p-2 cursor-crosshair select-none touch-none"
                >
                  <div
                    className="relative inline-block max-h-full max-w-full"
                    style={{
                      transform: `rotate(${currentPaper.rotation}deg) scale(${zoomLevelPaper})`,
                      transformOrigin: 'center center',
                      transition: isDrawingRoi ? 'none' : 'transform 0.2s ease-out'
                    }}
                  >
                    <img
                      ref={paperImageRef}
                      src={currentPaper.imageSrc}
                      alt="Bài kiểm tra"
                      draggable={false}
                      className="max-h-[260px] sm:max-h-[320px] xl:max-h-[380px] max-w-full object-contain rounded shadow-2xs pointer-events-none block"
                    />

                    {/* Hộp vùng chọn ROI - dùng % trong container bao bọc ảnh */}
                    {roiBox && paperImageRef.current && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${(roiBox.x / (paperImageRef.current.naturalWidth || 1)) * 100}%`,
                          top: `${(roiBox.y / (paperImageRef.current.naturalHeight || 1)) * 100}%`,
                          width: `${(roiBox.width / (paperImageRef.current.naturalWidth || 1)) * 100}%`,
                          height: `${(roiBox.height / (paperImageRef.current.naturalHeight || 1)) * 100}%`
                        }}
                        className="border-2 border-primary bg-primary/25 rounded pointer-events-none shadow-xs"
                      />
                    )}
                  </div>
                </div>

                {/* Thao tác trên vùng chọn ROI */}
                {roiBox && (
                  <div className="flex flex-wrap items-center gap-1.5 p-2 bg-primary-light/20 border border-primary/30 rounded-md text-2xs animate-fade-in">
                    <span className="font-semibold text-primary">Vùng chọn:</span>
                    <button
                      type="button"
                      onClick={() => handleScanRoi('all')}
                      disabled={isProcessing}
                      className="px-2 py-1 rounded bg-primary text-white font-semibold hover:bg-primary-hover shadow-2xs transition"
                    >
                      Nhận diện lại vùng này
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScanRoi('name')}
                      disabled={isProcessing}
                      className="px-2 py-1 rounded bg-white border border-primary text-primary font-semibold hover:bg-primary-light transition"
                    >
                      Chỉ lấy Họ tên
                    </button>
                    <button
                      type="button"
                      onClick={() => handleScanRoi('score')}
                      disabled={isProcessing}
                      className="px-2 py-1 rounded bg-white border border-primary text-primary font-semibold hover:bg-primary-light transition"
                    >
                      Chỉ lấy Điểm
                    </button>
                  </div>
                )}
              </div>

              {/* CỘT PHẢI (KHOẢNG 55%): Kết quả nhận diện bài thi, sửa trực tiếp, bảng tổng hợp */}
              <div className="lg:col-span-7 flex flex-col space-y-3">
                {/* Thanh tiến độ nhận diện */}
                {isProcessing && (
                  <div className="rounded-lg border border-primary/20 bg-primary-light/20 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-primary">
                      <span className="flex items-center gap-1.5">
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        {progressMessage}
                      </span>
                      <span>{progress}%</span>
                    </div>
                    <div className="h-1.5 w-full bg-primary/10 rounded-full overflow-hidden">
                      <div className="h-full bg-primary transition-all duration-300 rounded-full" style={{ width: `${progress}%` }} />
                    </div>
                  </div>
                )}

                {/* Thẻ hiển thị thông tin bài đang chọn (Cho phép chỉnh sửa bàn phím: Tab, Enter) */}
                {currentItem && (
                  <div className="rounded-lg border border-border bg-white p-3 shadow-2xs space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs border-b border-border/80 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-textPrimary">
                          Bài {activePaperIndex + 1}/{testPaperFiles.length}: {currentItem.fileName}
                        </span>
                        {/* 3-Level Confidence Badge cho Điểm số */}
                        {currentItem.scoreConfidence === 'confident' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            Điểm: Nhận diện rõ
                          </span>
                        )}
                        {currentItem.scoreConfidence === 'needs_review' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 border border-amber-300">
                            <AlertTriangle className="h-3 w-3 text-amber-600" />
                            Điểm: Cần kiểm tra
                          </span>
                        )}
                        {currentItem.scoreConfidence === 'unreadable' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-2xs font-semibold text-rose-700 border border-rose-200">
                            <AlertCircle className="h-3 w-3 text-rose-600" />
                            Điểm: Không đọc được
                          </span>
                        )}
                      </div>

                      {/* Trạng thái đối chiếu học sinh */}
                      <div>
                        {currentItem.status === 'valid' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            {currentItem.matchedStt ? `Khớp STT ${currentItem.matchedStt}` : 'Hợp lệ'}
                          </span>
                        )}
                        {currentItem.status === 'new_student' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-2xs font-semibold text-indigo-700 border border-indigo-200">
                            <UserPlus className="h-3 w-3 text-indigo-600" />
                            Chưa có trong bảng
                          </span>
                        )}
                        {currentItem.status === 'existing_score_diff' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 border border-amber-200">
                            <AlertTriangle className="h-3 w-3 text-amber-600" />
                            Khác điểm cũ (cần duyệt)
                          </span>
                        )}
                        {currentItem.status === 'duplicate_name' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 border border-amber-200">
                            <AlertTriangle className="h-3 w-3 text-amber-600" />
                            Trùng họ tên
                          </span>
                        )}
                        {currentItem.status === 'unclear' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-medium text-textSecondary border border-slate-200">
                            <HelpCircle className="h-3 w-3 text-amber-600" />
                            Cần xác minh
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Vùng xem trước ảnh cắt điểm (score crop thumbnail) */}
                    {currentItem.scoreCropImageSrc && (
                      <div className="flex flex-wrap items-center justify-between gap-2 p-2 bg-slate-50 border border-border/80 rounded-md text-2xs">
                        <div className="flex items-center gap-2.5">
                          <span className="font-semibold text-textSecondary shrink-0">Ảnh vùng điểm đã quét:</span>
                          <img
                            src={currentItem.scoreCropImageSrc}
                            alt="Vùng điểm cắt"
                            className="h-10 max-w-[130px] object-contain border border-border rounded bg-white shadow-2xs"
                          />
                          <span className="text-[11px] text-textSecondary">
                            {currentItem.detectionSource === 'red_ink'
                              ? '✨ Tự động nhận diện nét bút đỏ của giáo viên'
                              : currentItem.detectionSource === 'manual_roi'
                              ? '✂️ Đọc từ vùng khoanh thủ công'
                              : '📄 Đọc từ văn bản trên bài'}
                          </span>
                        </div>
                        {roiBox && (
                          <button
                            type="button"
                            onClick={() => handleScanRoi('score')}
                            className="px-2 py-1 rounded bg-white border border-primary text-primary font-semibold hover:bg-primary-light transition text-2xs"
                          >
                            Đọc lại từ vùng khoanh mới
                          </button>
                        )}
                      </div>
                    )}

                    {/* Cảnh báo nếu điểm hoặc tên cần kiểm tra */}
                    {(currentItem.scoreConfidence === 'needs_review' || currentItem.status === 'unclear' || !currentItem.studentName.trim()) && (
                      <div className="flex items-start gap-1.5 p-2 bg-amber-50/80 border border-amber-200 rounded text-2xs text-amber-900">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>Lưu ý:</strong> {currentItem.scoreConfidenceReason || currentItem.statusMessage || 'Vui lòng kiểm tra lại họ tên và điểm số trước khi xác nhận vào bảng điểm.'}
                        </div>
                      </div>
                    )}

                    {/* Form chỉnh sửa Họ tên & Điểm số trực tiếp */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                      <div className="sm:col-span-2 space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-2xs font-semibold text-textSecondary">
                            Họ và tên học sinh (Tab để sang điểm):
                          </label>
                          {currentItem.studentName.trim() === '' && (
                            <span className="text-[11px] text-rose-600 font-semibold">Chưa có tên</span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={currentItem.studentName}
                          onChange={(e) => handleUpdateItemName(currentItem.id, e.target.value)}
                          placeholder="Nhập họ và tên học sinh..."
                          className="w-full h-8 rounded border border-border bg-background px-2 text-xs font-semibold text-textPrimary focus:border-primary focus:bg-white focus:outline-none transition"
                        />

                        {/* Gợi ý học sinh trùng tên hoặc gần đúng */}
                        {currentItem.candidates && currentItem.candidates.length > 0 && (
                          <div className="flex items-center gap-1.5 pt-1">
                            <span className="text-[11px] font-bold text-amber-800 shrink-0">
                              {currentItem.status === 'duplicate_name' ? 'Trùng tên:' : 'Gợi ý:'}
                            </span>
                            <select
                              value={currentItem.targetRowId || ''}
                              onChange={(e) => {
                                const rowId = e.target.value;
                                const target = rows.find((r) => r.id === rowId);
                                if (target) {
                                  handleAssignStudentToPaper(currentItem.id, target);
                                }
                              }}
                              className="w-full h-7 text-2xs rounded border border-amber-300 bg-amber-50/70 px-1.5 text-textPrimary focus:border-primary focus:outline-none truncate font-medium"
                            >
                              <option value="">-- {currentItem.status === 'duplicate_name' ? 'Chọn đúng học sinh' : 'Chọn học sinh gợi ý'} ({currentItem.candidates.length} em) --</option>
                              {currentItem.candidates.map((c) => (
                                <option key={c.rowId} value={c.rowId}>
                                  STT {c.stt}: {c.studentName} {c.dob ? `(NS: ${c.dob}) ` : ''}{c.oldScoreRaw ? `(Điểm: ${c.oldScoreRaw})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {/* Chọn nhanh học sinh từ danh sách lớp */}
                        {rows.length > 0 && (
                          <div className="flex items-center gap-1.5 pt-1">
                            <span className="text-[11px] text-textSecondary shrink-0">Chọn từ lớp:</span>
                            <select
                              value={currentItem.targetRowId || ''}
                              onChange={(e) => {
                                const rowId = e.target.value;
                                const target = rows.find((r) => r.id === rowId);
                                if (target) {
                                  handleAssignStudentToPaper(currentItem.id, target);
                                }
                              }}
                              className="w-full h-7 text-2xs rounded border border-border bg-white px-1.5 text-textPrimary focus:border-primary focus:outline-none truncate"
                            >
                              <option value="">-- Chọn học sinh từ danh sách lớp --</option>
                              {rows.map((r, rIdx) => (
                                <option key={r.id} value={r.id}>
                                  STT {r.stt || rIdx + 1}: {r.studentName} {r.dob ? `(NS: ${r.dob}) ` : ''}{r.scoreRaw ? `(Điểm cũ: ${r.scoreRaw})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label className="text-2xs font-semibold text-textSecondary">Điểm tổng:</label>
                        <input
                          type="text"
                          value={currentItem.scoreRaw}
                          onChange={(e) => handleUpdateItemScore(currentItem.id, e.target.value)}
                          placeholder="0 - 10"
                          maxLength={5}
                          className="w-full h-8 rounded border border-border bg-background px-2 text-center text-sm font-bold text-primary focus:border-primary focus:bg-white focus:outline-none transition"
                        />
                        <span className="text-[10px] text-textSecondary text-center block">Thang điểm 10 (vd: 9,5)</span>
                      </div>
                    </div>

                    {/* Danh sách ứng viên điểm nếu bài thi có nhiều số */}
                    {currentItem.candidateScores.length > 1 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 text-2xs border-t border-border/60">
                        <span className="text-textSecondary font-medium">Bấm để chọn điểm khác:</span>
                        {currentItem.candidateScores.map((cs, cIdx) => (
                          <button
                            key={cIdx}
                            type="button"
                            onClick={() => handlePickCandidateScore(currentItem.id, cs.value)}
                            className={`px-2 py-0.5 rounded border text-2xs font-bold transition shadow-2xs ${
                              cs.value === currentItem.scoreRaw
                                ? 'bg-primary text-white border-primary'
                                : 'bg-blue-50 text-primary border-blue-200 hover:bg-primary hover:text-white'
                            }`}
                            title={cs.context}
                          >
                            {cs.value}đ
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bảng xem trước tổng hợp các bài kiểm tra */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-textPrimary">
                      Bảng tổng hợp kết quả ({testPaperItems.length} bài):
                    </span>
                    <div className="flex items-center gap-2 text-2xs">
                      <button
                        type="button"
                        onClick={() => setTestPaperItems((prev) => prev.map((it) => ({ ...it, selected: true })))}
                        className="text-primary hover:underline font-medium"
                      >
                        Chọn tất cả
                      </button>
                      <span className="text-border">|</span>
                      <button
                        type="button"
                        onClick={() => setTestPaperItems((prev) => prev.map((it) => ({ ...it, selected: false })))}
                        className="text-textSecondary hover:underline font-medium"
                      >
                        Bỏ chọn
                      </button>
                    </div>
                  </div>

                  {testPaperItems.length > 0 && (
                    <div className="rounded-card border border-border bg-white overflow-hidden shadow-2xs">
                      <div className="overflow-x-auto max-h-56 xl:max-h-64">
                        <table className="w-full text-left border-collapse text-[13px]">
                          <thead className="sticky top-0 z-10 bg-background/95 backdrop-blur-xs border-b border-border text-textSecondary text-2xs font-semibold">
                            <tr>
                              <th className="py-2 px-2.5 w-9 text-center">Chọn</th>
                              <th className="py-2 px-2.5 min-w-[170px]">Họ và tên</th>
                              <th className="py-2 px-2.5 w-24 text-center">Điểm tổng</th>
                              <th className="py-2 px-2.5 min-w-[190px]">Trạng thái / Đối chiếu</th>
                              <th className="py-2 px-2.5 w-10 text-center">Xóa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/80">
                            {testPaperItems.map((item) => (
                              <tr
                                key={item.id}
                                className={`h-[38px] transition-colors ${
                                  item.status === 'invalid_score' || item.status === 'missing_score' || item.status === 'unclear'
                                    ? 'bg-rose-50/40 hover:bg-rose-50/70'
                                    : item.status === 'existing_score_diff' || item.isDuplicateInBatch
                                    ? 'bg-amber-50/30 hover:bg-amber-50/60'
                                    : 'hover:bg-primary-light/20'
                                }`}
                              >
                                <td className="py-1 px-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={item.selected}
                                    onChange={() =>
                                      setTestPaperItems((prev) =>
                                        prev.map((it) => (it.id === item.id ? { ...it, selected: !it.selected } : it))
                                      )
                                    }
                                    className="h-3.5 w-3.5 rounded border-border text-primary cursor-pointer"
                                  />
                                </td>
                                <td className="py-1 px-2.5 font-medium text-textPrimary">
                                  <span>{item.studentName || 'Chưa rõ tên'}</span>
                                  <span className="text-[10px] text-textSecondary font-mono block">({item.fileName})</span>
                                </td>
                                <td className="py-1 px-2.5 text-center font-bold text-primary">
                                  <span>{item.scoreRaw || '-'}</span>
                                  {item.scoreConfidence === 'needs_review' && (
                                    <span className="block text-[10px] text-amber-700 font-normal">Cần duyệt</span>
                                  )}
                                </td>
                                <td className="py-1 px-2.5 text-xs">
                                  {item.isDuplicateInBatch && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-semibold text-amber-900 border border-amber-300 mr-1">
                                      <AlertTriangle className="h-3 w-3 text-amber-700" />
                                      Trùng bài
                                    </span>
                                  )}
                                  {item.status === 'valid' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold text-emerald-700 border border-emerald-200">
                                      <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                      {item.matchedStt ? `Khớp STT ${item.matchedStt}` : 'Hợp lệ'}
                                    </span>
                                  )}
                                  {item.status === 'new_student' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-2xs font-semibold text-indigo-700 border border-indigo-200">
                                      <UserPlus className="h-3 w-3 text-indigo-600" />
                                      Chưa có trong bảng
                                    </span>
                                  )}
                                  {item.status === 'existing_score_diff' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 border border-amber-200">
                                      <AlertTriangle className="h-3 w-3 text-amber-600" />
                                      Khác điểm cũ
                                    </span>
                                  )}
                                  {item.status === 'duplicate_name' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-semibold text-amber-900 border border-amber-300">
                                      <AlertTriangle className="h-3 w-3 text-amber-700" />
                                      Trùng tên
                                    </span>
                                  )}
                                  {item.status === 'approximate_match' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-2xs font-semibold text-blue-900 border border-blue-300">
                                      <AlertTriangle className="h-3 w-3 text-blue-700" />
                                      Gần giống
                                    </span>
                                  )}
                                  {item.status === 'not_found' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-2xs font-semibold text-rose-900 border border-rose-300">
                                      <AlertCircle className="h-3 w-3 text-rose-700" />
                                      Không có trong lớp
                                    </span>
                                  )}
                                  {item.status === 'unclear' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-medium text-textSecondary border border-slate-200">
                                      <HelpCircle className="h-3 w-3 text-amber-600" />
                                      Cần kiểm tra
                                    </span>
                                  )}
                                  {item.status === 'missing_score' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-2xs font-medium text-rose-700 border border-rose-200">
                                      <AlertCircle className="h-3 w-3 text-rose-600" />
                                      Thiếu điểm
                                    </span>
                                  )}
                                  {item.status === 'invalid_score' && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-2xs font-medium text-rose-700 border border-rose-200">
                                      <AlertCircle className="h-3 w-3 text-rose-600" />
                                      Điểm sai
                                    </span>
                                  )}
                                </td>
                                <td className="py-1 px-2.5 text-center">
                                  <button
                                    type="button"
                                    onClick={() => setTestPaperItems((prev) => prev.filter((it) => it.id !== item.id))}
                                    className="p-1 text-textSecondary hover:text-rose-600 transition"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Thanh điều khiển xác nhận */}
                      <div className="border-t border-border bg-background/50 px-3 py-2 flex items-center justify-between text-2xs">
                        <span className="text-textSecondary">* Chỉ dòng được đánh dấu chọn mới được nạp vào bảng điểm</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setTestPaperItems([])}
                            className="rounded-md border border-border px-2.5 py-1 text-xs font-medium text-textSecondary hover:bg-slate-100 transition"
                          >
                            Hủy kết quả
                          </button>
                          <button
                            type="button"
                            onClick={handleConfirmApply}
                            disabled={selectedTestCount === 0}
                            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover transition shadow-2xs disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>Xác nhận cập nhật vào bảng điểm ({selectedTestCount} bài)</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================
          CHẾ ĐỘ 2: QUÉT BẢNG ĐIỂM (TỐI ƯU DESKTOP 2 CỘT 45% / 55%)
         ======================================================== */}
      {mode === 'grade_sheet' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessing}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white px-3 text-xs font-medium text-textPrimary hover:bg-slate-50 transition shadow-2xs disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5 text-primary" />
                <span>Tải ảnh bảng điểm từ máy tính</span>
              </button>
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-50/80 border border-blue-200 text-primary text-2xs font-semibold">
                <Clipboard className="h-3 w-3" />
                Dán ảnh: <strong>Ctrl + V</strong>
              </span>
            </div>

            {sheetImageSrc && (
              <button
                type="button"
                onClick={handleRunOcrSheet}
                disabled={isProcessing}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3.5 text-xs font-semibold text-white hover:bg-primary-hover transition shadow-2xs disabled:opacity-50"
              >
                {isProcessing ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang nhận diện...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Nhận diện bảng điểm</span>
                  </>
                )}
              </button>
            )}
          </div>

          {!sheetImageSrc ? (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="cursor-pointer border-2 border-dashed border-border rounded-xl p-8 text-center hover:border-primary/60 hover:bg-primary-light/10 transition-colors"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-light/40 text-primary mb-3">
                <TableProperties className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold text-textPrimary">Kéo thả ảnh bảng điểm vào đây hoặc bấm để chọn file</h3>
              <p className="text-2xs text-textSecondary mt-1 max-w-md mx-auto">
                Hỗ trợ bảng dạng STT | Họ và tên | Điểm. Giáo viên có thể chụp màn hình (Win + Shift + S) rồi nhấn <strong>Ctrl + V</strong> để dán trực tiếp.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Cột trái 45%: Ảnh bảng điểm */}
              <div className="lg:col-span-5 flex flex-col space-y-2">
                <div className="flex items-center justify-between text-2xs text-textSecondary border-b border-border/80 pb-1.5">
                  <span className="font-semibold truncate max-w-[200px]" title={sheetImageName}>
                    {sheetImageName || 'Ảnh bảng điểm'}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSheetRotation((r) => (r + 90) % 360)}
                      className="rounded p-1 text-textSecondary hover:text-primary transition"
                      title="Xoay 90°"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetZoom((z) => Math.min(2.5, z + 0.25))}
                      className="rounded p-1 text-textSecondary hover:text-primary transition"
                      title="Phóng to"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSheetZoom((z) => Math.max(0.5, z - 0.25))}
                      className="rounded p-1 text-textSecondary hover:text-primary transition"
                      title="Thu nhỏ"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSheetImageSrc(null);
                        setSheetParsedResult(null);
                        setSheetPreviewRows([]);
                      }}
                      className="rounded p-1 text-textSecondary hover:text-rose-600 transition"
                      title="Xóa ảnh"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="border border-border rounded-lg bg-slate-900/5 h-[280px] sm:h-[340px] xl:h-[400px] flex items-center justify-center overflow-auto p-2">
                  <img
                    src={sheetImageSrc}
                    alt="Bảng điểm OCR"
                    style={{
                      transform: `rotate(${sheetRotation}deg) scale(${sheetZoom})`,
                      transition: 'transform 0.2s ease-out'
                    }}
                    className="max-h-full max-w-full object-contain rounded shadow-2xs select-none"
                  />
                </div>
              </div>

              {/* Cột phải 55%: Bảng kết quả */}
              <div className="lg:col-span-7 flex flex-col space-y-3">
                {sheetParsedResult?.items.some((item) => item.stt !== null) && (
                  <label className="flex flex-col gap-1 text-xs text-textSecondary">
                    Đọc thêm bằng AI từ ảnh đã cắt và che họ tên, chỉ để số thứ tự và cột điểm đang chọn.
                    <input type="file" accept="image/png,image/jpeg,image/webp" disabled={isProcessing}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        if (file && file.size <= MAX_FILE_SIZE) void handleAiSheetColumn(file);
                        else if (file) setErrorMessage('Ảnh cột điểm phải nhỏ hơn 10 MB.');
                      }} />
                  </label>
                )}
                {sheetPreviewRows.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-border pb-2 text-xs">
                      <span className="font-bold text-textPrimary">
                        Kết quả nhận diện ({sheetPreviewRows.length} dòng):
                      </span>

                      {sheetParsedResult && sheetParsedResult.hasMultipleScoreColumns && (
                        <div className="flex items-center gap-1.5 text-2xs">
                          <label className="font-semibold text-textSecondary shrink-0">Cột điểm:</label>
                          <select
                            value={selectedColumnIndex}
                            onChange={(e) => {
                              const idx = parseInt(e.target.value, 10);
                              setSelectedColumnIndex(idx);
                              if (sheetParsedResult) {
                                setSheetPreviewRows(buildImagePreviewRows(sheetParsedResult, rows, idx));
                              }
                            }}
                            className="h-7 rounded border border-border bg-white px-2 text-2xs font-medium text-textPrimary focus:border-primary focus:outline-none"
                          >
                            {sheetParsedResult.detectedColumns.map((col) => (
                              <option key={col.index} value={col.index}>
                                {col.headerName}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="rounded-card border border-border bg-white overflow-hidden shadow-2xs">
                      <div className="overflow-x-auto max-h-56 xl:max-h-64">
                        <table className="w-full text-left border-collapse text-[13px]">
                          <thead className="sticky top-0 z-10 bg-background/95 backdrop-blur-xs border-b border-border text-textSecondary text-2xs font-semibold">
                            <tr>
                              <th className="py-2 px-2.5 w-9 text-center">Chọn</th>
                              <th className="py-2 px-2.5 min-w-[190px]">Họ và tên</th>
                              <th className="py-2 px-2.5 w-24 text-center">Điểm nhận diện</th>
                              <th className="py-2 px-2.5 min-w-[200px]">Trạng thái / Đối chiếu</th>
                              <th className="py-2 px-2.5 w-10 text-center">Xóa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/80">
                            {sheetPreviewRows.map((row) => {
                              const isError = row.status === 'invalid_score' || row.status === 'missing_score' || row.status === 'unclear';
                              const isDiff = row.status === 'existing_score_diff';
                              const isDuplicate = row.status === 'duplicate_name';
                              const isApproximate = row.status === 'approximate_match';
                              const isNotFound = row.status === 'not_found';
                              const isNew = row.status === 'new_student';
                              const isUnconfirmed = (isDuplicate || isApproximate || isNotFound) && !row.targetRowId;

                              return (
                                <tr
                                  key={row.id}
                                  className={`h-[38px] transition-colors ${
                                    isError
                                      ? 'bg-rose-50/40 hover:bg-rose-50/70'
                                      : isDiff || isDuplicate || isApproximate
                                      ? 'bg-amber-50/30 hover:bg-amber-50/60'
                                      : isNotFound
                                      ? 'bg-rose-50/30 hover:bg-rose-50/50'
                                      : 'hover:bg-primary-light/20'
                                  }`}
                                >
                                  <td className="py-1 px-2.5 text-center">
                                    <input
                                      type="checkbox"
                                      checked={row.selected}
                                      disabled={isError || isUnconfirmed}
                                      onChange={() =>
                                        setSheetPreviewRows((prev) =>
                                          prev.map((r) => (r.id === row.id ? { ...r, selected: !r.selected } : r))
                                        )
                                      }
                                      className="h-3.5 w-3.5 rounded border-border text-primary cursor-pointer disabled:cursor-not-allowed"
                                    />
                                  </td>
                                  <td className="py-1 px-2.5">
                                    <div className="space-y-1">
                                      <span className="font-medium text-textPrimary text-xs block">{row.studentName}</span>

                                      {/* Dropdown trùng họ tên */}
                                      {isDuplicate && row.candidates && (
                                        <div className="flex items-center gap-1 text-2xs text-amber-800 bg-amber-50 p-1 rounded border border-amber-200">
                                          <select
                                            value={row.targetRowId || ''}
                                            onChange={(e) => handleSelectCandidateInSheet(row.id, e.target.value)}
                                            className="h-6 text-2xs font-medium rounded border border-amber-300 bg-white px-1 text-textPrimary focus:outline-none focus:border-primary w-full"
                                          >
                                            <option value="">-- Chọn đúng học sinh ({row.candidates.length} em trùng tên) --</option>
                                            {row.candidates.map((c) => (
                                              <option key={c.rowId} value={c.rowId}>
                                                STT {c.stt}: {c.studentName} {c.dob ? `(NS: ${c.dob}) ` : ''}{c.oldScoreRaw ? `(Điểm: ${c.oldScoreRaw})` : '(Chưa có điểm)'}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      )}

                                      {/* Dropdown gợi ý gần đúng */}
                                      {isApproximate && row.candidates && (
                                        <div className="flex items-center gap-1 text-2xs text-blue-800 bg-blue-50 p-1 rounded border border-blue-200">
                                          <select
                                            value={row.targetRowId || ''}
                                            onChange={(e) => handleSelectCandidateInSheet(row.id, e.target.value)}
                                            className="h-6 text-2xs font-medium rounded border border-blue-300 bg-white px-1 text-textPrimary focus:outline-none focus:border-primary w-full"
                                          >
                                            <option value="">-- Gợi ý tên gần giống ({row.candidates.length} em): Bấm để chọn --</option>
                                            {row.candidates.map((c) => (
                                              <option key={c.rowId} value={c.rowId}>
                                                STT {c.stt}: {c.studentName} {c.dob ? `(NS: ${c.dob}) ` : ''}{c.oldScoreRaw ? `(Điểm: ${c.oldScoreRaw})` : ''}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      )}

                                      {/* Dropdown chọn từ lớp nếu không tìm thấy */}
                                      {isNotFound && rows.some((r) => r.studentName.trim()) && (
                                        <div className="flex items-center gap-1 text-2xs text-rose-800 bg-rose-50 p-1 rounded border border-rose-200">
                                          <select
                                            value={row.targetRowId || ''}
                                            onChange={(e) => handleSelectCandidateInSheet(row.id, e.target.value)}
                                            className="h-6 text-2xs font-medium rounded border border-rose-300 bg-white px-1 text-textPrimary focus:outline-none focus:border-primary w-full"
                                          >
                                            <option value="">-- Không có trong lớp: Chọn học sinh thủ công --</option>
                                            {rows
                                              .filter((r) => r.studentName.trim())
                                              .map((r, rIdx) => (
                                                <option key={r.id} value={r.id}>
                                                  STT {r.stt || rIdx + 1}: {r.studentName} {r.dob ? `(NS: ${r.dob}) ` : ''}
                                                </option>
                                              ))}
                                          </select>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-1 px-2.5 text-center font-bold text-primary">{row.newScoreRaw}</td>
                                  <td className="py-1 px-2.5 text-xs">
                                    {row.status === 'valid' && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-2xs font-semibold text-emerald-700 border border-emerald-200">
                                        <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                        {row.matchedStt ? `Khớp STT ${row.matchedStt}` : 'Hợp lệ'}
                                      </span>
                                    )}
                                    {isNew && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-2xs font-semibold text-indigo-700 border border-indigo-200">
                                        <UserPlus className="h-3 w-3 text-indigo-600" />
                                        Chưa có trong bảng
                                      </span>
                                    )}
                                    {isDiff && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 border border-amber-200">
                                        <AlertTriangle className="h-3 w-3 text-amber-600" />
                                        Điểm cũ: {row.oldScoreRaw} → {row.newScoreRaw}
                                      </span>
                                    )}
                                    {isDuplicate && !row.targetRowId && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-semibold text-amber-900 border border-amber-300">
                                        <AlertTriangle className="h-3 w-3 text-amber-700" />
                                        Trùng tên - Chọn bên trái
                                      </span>
                                    )}
                                    {isApproximate && !row.targetRowId && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-2xs font-semibold text-blue-900 border border-blue-300">
                                        <AlertTriangle className="h-3 w-3 text-blue-700" />
                                        Gần giống - Cần xác nhận
                                      </span>
                                    )}
                                    {isNotFound && !row.targetRowId && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-2xs font-semibold text-rose-900 border border-rose-300">
                                        <AlertCircle className="h-3 w-3 text-rose-700" />
                                        Không tìm thấy trong lớp
                                      </span>
                                    )}
                                    {isError && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-2xs font-medium text-rose-700 border border-rose-200">
                                        <AlertCircle className="h-3 w-3 text-rose-600" />
                                        {row.statusMessage || 'Lỗi dữ liệu'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-1 px-2.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => setSheetPreviewRows((prev) => prev.filter((r) => r.id !== row.id))}
                                      className="p-1 text-textSecondary hover:text-rose-600 transition"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="border-t border-border bg-background/50 px-3 py-2 flex items-center justify-between text-2xs">
                        <span className="text-textSecondary">* Chỉ dòng được chọn mới được cập nhật</span>
                        <button
                          type="button"
                          onClick={handleConfirmApply}
                          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover transition shadow-2xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Xác nhận cập nhật vào bảng điểm</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
