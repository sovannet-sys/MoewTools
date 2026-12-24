import React, { useState, useRef, useMemo, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Scissors,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { ToolId } from '../types';
import { formatBytes } from '../utils/formatters';
import {
  clipPdfPages,
  inspectClipPdf,
  parsePageRanges,
  sanitizeClipFileName,
} from '../utils/pdfClipper';
import { useLanguage } from '../context/LanguageContext';

interface ClipPdfToolProps {
  onBack: (id: ToolId) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const ClipPdfTool: React.FC<ClipPdfToolProps> = ({ onBack, onToast }) => {
  const { language } = useLanguage();
  const isKm = language === 'km';

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [totalPages, setTotalPages] = useState<number | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);

  const [rangeInput, setRangeInput] = useState('');
  const [isClipping, setIsClipping] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressStatus, setProgressStatus] = useState('');

  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [clippedStats, setClippedStats] = useState<{
    pageCount: number;
    summary: string;
    originalSize: number;
    clippedSize: number;
  } | null>(null);

  // User MUST enter a custom name before downloading
  const [newFileName, setNewFileName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [isSuccessModalOpen, setIsSuccessModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Revoke object URL on change or unmount
  useEffect(() => {
    return () => {
      if (downloadUrl) {
        URL.revokeObjectURL(downloadUrl);
      }
    };
  }, [downloadUrl]);

  // Close popup on Escape key
  useEffect(() => {
    if (!isSuccessModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSuccessModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSuccessModalOpen]);

  const parsedRange = useMemo(() => {
    if (!totalPages) {
      return { pages: [], error: null, summary: '' };
    }
    return parsePageRanges(rangeInput, totalPages);
  }, [rangeInput, totalPages]);

  const sanitizedFileName = useMemo(() => sanitizeClipFileName(newFileName), [newFileName]);
  const isFileNameValid = sanitizedFileName.length > 0;

  const invalidateResult = () => {
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
    }
    setDownloadUrl(null);
    setClippedStats(null);
    setNewFileName('');
    setNameTouched(false);
    setIsSuccessModalOpen(false);
    setProgressPercent(0);
    setProgressStatus('');
  };

  const handleFileSelected = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onToast(
        isKm ? 'សូមជ្រើសរើសឯកសារ PDF ដែលត្រឹមត្រូវ។' : 'Please select a valid PDF file.',
        true
      );
      return;
    }

    invalidateResult();
    setSelectedFile(file);
    setTotalPages(null);
    setRangeInput('');
    setIsInspecting(true);

    try {
      const buffer = await file.arrayBuffer();
      const pages = await inspectClipPdf(buffer);
      setTotalPages(pages);
      onToast(
        isKm
          ? `បានផ្ទុកឯកសារ PDF ចំនួន ${pages} ទំព័រ។`
          : `Loaded PDF with ${pages} ${pages === 1 ? 'page' : 'pages'}.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to read PDF file.';
      setSelectedFile(null);
      setTotalPages(null);
      onToast(msg, true);
    } finally {
      setIsInspecting(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  };

  const handleRangeChange = (value: string) => {
    setRangeInput(value);
    if (downloadUrl) {
      invalidateResult();
    }
  };

  const applyQuickRange = (preset: string) => {
    handleRangeChange(preset);
  };

  const handleReset = () => {
    invalidateResult();
    setSelectedFile(null);
    setTotalPages(null);
    setRangeInput('');
    setIsInspecting(false);
    setIsClipping(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClipPdf = async () => {
    if (!selectedFile || !totalPages) return;
    if (parsedRange.error) {
      onToast(parsedRange.error, true);
      return;
    }
    if (parsedRange.pages.length === 0) {
      onToast(
        isKm ? 'សូមបញ្ចូលចន្លោះទំព័រដែលអ្នកចង់កាត់។' : 'Please enter the page range you want to clip.',
        true
      );
      return;
    }

    invalidateResult();
    setIsClipping(true);
    setProgressPercent(5);
    setProgressStatus(isKm ? 'កំពុងអានឯកសារ PDF...' : 'Reading PDF file...');

    try {
      const bytes = await selectedFile.arrayBuffer();
      const result = await clipPdfPages(bytes, parsedRange.pages, {
        onProgress: (percent, status) => {
          setProgressPercent(percent);
          setProgressStatus(status);
        },
      });

      const exactBuffer = result.clippedBytes.buffer.slice(
        result.clippedBytes.byteOffset,
        result.clippedBytes.byteOffset + result.clippedBytes.byteLength
      );
      const blob = new Blob([exactBuffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      setDownloadUrl(url);
      setClippedStats({
        pageCount: result.pageCount,
        summary: parsedRange.summary,
        originalSize: result.originalSize,
        clippedSize: result.clippedSize,
      });
      setIsSuccessModalOpen(true);

      onToast(
        isKm
          ? `បានកាត់ ${result.pageCount} ទំព័ររួចរាល់! សូមដាក់ឈ្មោះឯកសារថ្មីដើម្បីទាញយក។`
          : `Clipped ${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}! Name your new PDF to download.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to clip PDF.';
      onToast(msg, true);
      setProgressPercent(0);
      setProgressStatus('');
    } finally {
      setIsClipping(false);
    }
  };

  const handleDownloadClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isFileNameValid) {
      e.preventDefault();
      setNameTouched(true);
      onToast(
        isKm
          ? 'សូមដាក់ឈ្មោះឯកសារ PDF ថ្មីជាមុនសិនមុននឹងទាញយក។'
          : 'Please enter a name for your new PDF file before downloading.',
        true
      );
      return;
    }
    onToast(
      isKm
        ? `កំពុងទាញយក "${sanitizedFileName}"...`
        : `Downloading "${sanitizedFileName}"...`
    );
    // Defer unmount briefly so the browser finishes initiating the anchor download
    setTimeout(() => {
      setIsSuccessModalOpen(false);
    }, 150);
  };

  return (
    <div id="clip-pdf-tool-container" className="max-w-4xl mx-auto space-y-6 animate-in fade-in duration-200">
      {/* Back button */}
      <button
        id="btn-clip-back-to-home"
        type="button"
        onClick={() => onBack('home')}
        className="inline-flex items-center space-x-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 transition cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{isKm ? 'ត្រឡប់ទៅឧបករណ៍ទាំងអស់' : 'Back to All Tools'}</span>
      </button>

      {/* Header card */}
      <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-violet-500/10 dark:bg-violet-500/20 text-violet-600 dark:text-violet-400 flex items-center justify-center">
              <Scissors className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                ClipPDF
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                {isKm
                  ? 'ជ្រើសរើសចន្លោះទំព័រពីឯកសារ PDF ពេញលេញ ហើយរក្សាទុកជាឯកសារ PDF ថ្មីជាមួយឈ្មោះដែលអ្នកកំណត់'
                  : 'Extract any page range from a full PDF and save it as a newly named PDF file'}
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-900/50">
            {isKm ? 'រក្សាគុណភាពដើម 100%' : 'Lossless Clip'}
          </span>
        </div>
      </div>

      {/* Main interactive card */}
      <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
        {/* Step 1: Upload full PDF */}
        {!selectedFile ? (
          <div
            id="clip-dropzone"
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-violet-500 dark:hover:border-violet-500 transition-all rounded-3xl p-8 sm:p-10 text-center cursor-pointer bg-slate-50/50 dark:bg-slate-900/40 hover:bg-violet-50/20 dark:hover:bg-violet-950/20 group"
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-violet-50 dark:bg-violet-950/50 text-violet-600 dark:text-violet-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
              <UploadCloud className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {isKm
                ? 'ចុចដើម្បីបង្ហោះ ឬអូសទម្លាក់ឯកសារ PDF ពេញលេញនៅទីនេះ'
                : 'Click to upload or drag & drop a full PDF file'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isKm
                ? 'ដំណើរការក្នុងកម្មវិធីរុករករបស់អ្នក 100% ឯកជនភាពពេញលេញ'
                : 'Supports any page count \u2022 100% Client-Side Privacy'}
            </p>
            <input
              id="clip-file-input"
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFileSelected(e.target.files[0]);
                }
              }}
            />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Uploaded file summary */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-3">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {selectedFile.name}
                  </p>
                  <div className="flex items-center space-x-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{formatBytes(selectedFile.size)}</span>
                    <span>&bull;</span>
                    {isInspecting ? (
                      <span className="inline-flex items-center space-x-1 text-violet-600 dark:text-violet-400 font-semibold">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>{isKm ? 'កំពុងពិនិត្យទំព័រ...' : 'Counting pages...'}</span>
                      </span>
                    ) : (
                      <span className="font-bold text-violet-600 dark:text-violet-400">
                        {totalPages} {totalPages === 1 ? 'page' : 'pages'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                id="btn-clip-change-file"
                type="button"
                disabled={isClipping}
                onClick={handleReset}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isKm ? 'ប្ដូរឯកសារ' : 'Change PDF'}</span>
              </button>
            </div>

            {/* Step 2: Enter page range */}
            {totalPages && !isInspecting && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="clip-range-input"
                      className="text-xs font-extrabold text-slate-800 dark:text-slate-200 uppercase tracking-wider"
                    >
                      {isKm ? 'បញ្ចូលចន្លោះទំព័រ (Page Range)' : 'Enter Page Range'}
                    </label>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isKm ? `ចន្លោះដែលអាចជ្រើសបាន: 1 - ${totalPages}` : `Available: 1 - ${totalPages}`}
                    </span>
                  </div>

                  <input
                    id="clip-range-input"
                    type="text"
                    value={rangeInput}
                    onChange={(e) => handleRangeChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && parsedRange.pages.length > 0 && !parsedRange.error && !isClipping) {
                        handleClipPdf();
                      }
                    }}
                    disabled={isClipping}
                    placeholder={
                      totalPages >= 5
                        ? isKm
                          ? 'ឧទាហរណ៍: 1-3 ឬ 2, 4, 6-8'
                          : 'e.g. 1-3 or 2, 4, 6-8'
                        : totalPages > 1
                        ? `e.g. 1-${totalPages}`
                        : 'e.g. 1'
                    }
                    className={`w-full px-4 py-3.5 bg-white dark:bg-slate-900 border rounded-2xl text-sm font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 transition ${
                      parsedRange.error
                        ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-500/40'
                        : parsedRange.pages.length > 0
                        ? 'border-violet-400 dark:border-violet-500 focus:ring-violet-500/40'
                        : 'border-slate-200 dark:border-slate-700 focus:ring-violet-500/40'
                    }`}
                  />

                  {/* Quick picks */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      {isKm ? 'ជម្រើសរហ័ស:' : 'Quick pick:'}
                    </span>
                    <button
                      type="button"
                      disabled={isClipping}
                      onClick={() => applyQuickRange('1')}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/70 hover:bg-violet-100 dark:hover:bg-violet-950/60 text-slate-700 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 text-[11px] font-bold transition cursor-pointer"
                    >
                      {isKm ? 'ទំព័រទី 1' : 'Page 1'}
                    </button>
                    {totalPages >= 3 && (
                      <button
                        type="button"
                        disabled={isClipping}
                        onClick={() => applyQuickRange('1-3')}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/70 hover:bg-violet-100 dark:hover:bg-violet-950/60 text-slate-700 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 text-[11px] font-bold transition cursor-pointer"
                      >
                        1-3
                      </button>
                    )}
                    {totalPages >= 2 && (
                      <button
                        type="button"
                        disabled={isClipping}
                        onClick={() => applyQuickRange(`${Math.ceil(totalPages / 2)}-${totalPages}`)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/70 hover:bg-violet-100 dark:hover:bg-violet-950/60 text-slate-700 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 text-[11px] font-bold transition cursor-pointer"
                      >
                        {isKm ? 'ពាក់កណ្តាលចុងក្រោយ' : 'Last half'}
                      </button>
                    )}
                    {totalPages >= 2 && (
                      <button
                        type="button"
                        disabled={isClipping}
                        onClick={() => applyQuickRange(`${totalPages}`)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/70 hover:bg-violet-100 dark:hover:bg-violet-950/60 text-slate-700 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 text-[11px] font-bold transition cursor-pointer"
                      >
                        {isKm ? 'ទំព័រចុងក្រោយ' : 'Last page'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isClipping}
                      onClick={() => applyQuickRange(totalPages === 1 ? '1' : `1-${totalPages}`)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/70 hover:bg-violet-100 dark:hover:bg-violet-950/60 text-slate-700 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 text-[11px] font-bold transition cursor-pointer"
                    >
                      {isKm ? 'គ្រប់ទំព័រ' : 'All pages'}
                    </button>
                  </div>

                  {/* Validation / Preview feedback */}
                  {parsedRange.error ? (
                    <div
                      id="clip-range-error"
                      className="flex items-start space-x-2 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 rounded-xl px-3.5 py-2.5"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{parsedRange.error}</span>
                    </div>
                  ) : parsedRange.pages.length > 0 ? (
                    <div
                      id="clip-range-preview"
                      className="flex items-center space-x-2 text-xs font-semibold text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/40 border border-violet-200/80 dark:border-violet-900/50 rounded-xl px-3.5 py-2.5"
                    >
                      <Sparkles className="w-4 h-4 shrink-0" />
                      <span>
                        {isKm
                          ? `នឹងរក្សាទុក ${parsedRange.pages.length} ទំព័រ (ទំព័រ: ${parsedRange.summary})`
                          : `Will clip ${parsedRange.pages.length} ${
                              parsedRange.pages.length === 1 ? 'page' : 'pages'
                            } (Pages: ${parsedRange.summary})`}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* Clip button */}
                <button
                  id="btn-clip-action"
                  type="button"
                  onClick={handleClipPdf}
                  disabled={isClipping || Boolean(parsedRange.error) || parsedRange.pages.length === 0}
                  className="w-full py-4 px-6 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-2xl font-bold text-sm shadow-lg shadow-violet-500/25 flex items-center justify-center space-x-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isClipping ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isKm ? 'កំពុងកាត់ទំព័រ PDF...' : 'Clipping PDF Pages...'}</span>
                    </>
                  ) : (
                    <>
                      <Scissors className="w-4 h-4" />
                      <span>
                        {parsedRange.pages.length > 0
                          ? isKm
                            ? `កាត់ ${parsedRange.pages.length} ទំព័រជា PDF ថ្មី`
                            : `Clip ${parsedRange.pages.length} ${
                                parsedRange.pages.length === 1 ? 'Page' : 'Pages'
                              } to New PDF`
                          : isKm
                          ? 'កាត់ទំព័រ PDF'
                          : 'Clip Pages to New PDF'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Progress bar */}
            {isClipping && (
              <div
                id="clip-progress-container"
                className="space-y-2 p-5 bg-violet-50 dark:bg-violet-950/30 rounded-2xl border border-violet-200 dark:border-violet-900/50"
              >
                <div className="flex justify-between items-center text-xs font-bold text-violet-900 dark:text-violet-200">
                  <div className="flex items-center space-x-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-600" />
                    <span>{progressStatus || 'Clipping pages...'}</span>
                  </div>
                  <span>{progressPercent}%</span>
                </div>
                <div className="w-full bg-violet-200 dark:bg-violet-900/50 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-violet-600 to-indigo-600 h-full transition-all duration-300 rounded-full"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}

          </div>
        )}
      </div>

      {/* Step 3 Popup: Name new PDF file & Download */}
      <AnimatePresence>
        {isSuccessModalOpen && downloadUrl && clippedStats && !isClipping && (
          <motion.div
            key="clip-success-modal"
            id="clip-success-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clip-success-modal-title"
            initial="hidden"
            animate="visible"
            exit="exit"
            variants={{
              hidden: {},
              visible: {},
              exit: { transition: { duration: 0.35 } },
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            {/* Dedicated GPU-composited dimmed background layer */}
            <motion.div
              aria-hidden="true"
              variants={{
                hidden: { opacity: 0 },
                visible: {
                  opacity: 1,
                  transition: { duration: 0.35, ease: [0.4, 0, 0.2, 1] },
                },
                exit: {
                  opacity: 0,
                  transition: { duration: 0.28, ease: [0.4, 0, 1, 1] },
                },
              }}
              onClick={() => setIsSuccessModalOpen(false)}
              className="fixed inset-0 bg-slate-900/55 will-change-[opacity]"
            />

            <motion.div
              id="clip-success-card"
              variants={{
                hidden: { opacity: 0, scale: 0.95, y: 14 },
                visible: {
                  opacity: 1,
                  scale: 1,
                  y: 0,
                  transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
                },
                exit: {
                  opacity: 0,
                  scale: 0.97,
                  y: 8,
                  transition: { duration: 0.22, ease: [0.4, 0, 1, 1] },
                },
              }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full max-w-lg p-6 sm:p-7 bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-800/60 rounded-3xl shadow-2xl space-y-5 will-change-transform"
            >
            <button
              id="btn-close-clip-modal"
              type="button"
              onClick={() => setIsSuccessModalOpen(false)}
              aria-label="Close popup"
              className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center space-x-3 pr-8">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <p
                  id="clip-success-modal-title"
                  className="text-base font-extrabold text-slate-900 dark:text-white"
                >
                  {isKm ? 'កាត់ឯកសារ PDF រួចរាល់!' : 'Your Clipped PDF Is Ready!'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {isKm
                    ? `ទំព័រ ${clippedStats.summary} \u2022 ${clippedStats.pageCount} ទំព័រ \u2022 ទំហំ ${formatBytes(clippedStats.clippedSize)}`
                    : `Pages ${clippedStats.summary} \u2022 ${clippedStats.pageCount} ${
                        clippedStats.pageCount === 1 ? 'page' : 'pages'
                      } \u2022 ${formatBytes(clippedStats.clippedSize)}`}
                </p>
              </div>
            </div>

            {/* Required File Name Input */}
            <div className="space-y-1.5">
              <label
                htmlFor="clip-output-filename-input"
                className="flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-200"
              >
                <span>
                  {isKm ? 'ដាក់ឈ្មោះឯកសារ PDF ថ្មី' : 'Name Your New PDF File'}{' '}
                  <span className="text-rose-500">*</span>
                </span>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {isKm ? 'តម្រូវឱ្យបំពេញមុនទាញយក' : 'Required to download'}
                </span>
              </label>
              <div className="relative flex items-center">
                <input
                  id="clip-output-filename-input"
                  type="text"
                  value={newFileName}
                  onChange={(e) => {
                    setNewFileName(e.target.value);
                    if (!nameTouched) setNameTouched(true);
                  }}
                  onBlur={() => setNameTouched(true)}
                  placeholder={
                    isKm ? 'ឧទាហរណ៍: ជំពូកទី១-សង្ខេប' : 'Enter new file name (e.g. chapter-1)'
                  }
                  autoFocus
                  className={`w-full pl-4 pr-14 py-3 bg-slate-50 dark:bg-slate-900 border rounded-2xl text-sm font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 transition ${
                    nameTouched && !isFileNameValid
                      ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-500/40'
                      : isFileNameValid
                      ? 'border-emerald-400 dark:border-emerald-500 focus:ring-emerald-500/40'
                      : 'border-slate-300 dark:border-slate-600 focus:ring-emerald-500/40'
                  }`}
                />
                <span className="absolute right-4 text-xs font-bold text-slate-400 dark:text-slate-500 pointer-events-none select-none">
                  .pdf
                </span>
              </div>
              {nameTouched && !isFileNameValid ? (
                <p
                  id="clip-filename-error"
                  className="text-[11px] font-semibold text-rose-600 dark:text-rose-400"
                >
                  {isKm
                    ? 'សូមបញ្ចូលឈ្មោះឯកសារ PDF ថ្មីមុននឹងទាញយក។'
                    : 'Please enter a valid file name before downloading.'}
                </p>
              ) : isFileNameValid ? (
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {isKm
                    ? `នឹងរក្សាទុកជា: ${sanitizedFileName}`
                    : `Will save as: ${sanitizedFileName}`}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <a
                id="btn-download-clipped-pdf"
                href={isFileNameValid ? downloadUrl : undefined}
                download={isFileNameValid ? sanitizedFileName : undefined}
                onClick={handleDownloadClick}
                aria-disabled={!isFileNameValid}
                className={`flex-1 py-3.5 px-6 rounded-2xl font-bold text-xs flex items-center justify-center space-x-2 transition text-center ${
                  isFileNameValid
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-500/20 cursor-pointer'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                }`}
              >
                <Download className="w-4 h-4" />
                <span>
                  {isFileNameValid
                    ? isKm
                      ? `ទាញយក (${formatBytes(clippedStats.clippedSize)})`
                      : `Download (${formatBytes(clippedStats.clippedSize)})`
                    : isKm
                    ? 'ដាក់ឈ្មោះឯកសារដើម្បីទាញយក'
                    : 'Enter File Name to Download'}
                </span>
              </a>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
