import React, { useState, useRef, useMemo, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  Download,
  FileText,
  GripVertical,
  LayoutGrid,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  UploadCloud,
  X,
} from 'lucide-react';
import { ToolId } from '../types';
import { formatBytes } from '../utils/formatters';
import {
  exportOrganizedPdf,
  loadPdfPageThumbnails,
  normalizeRotation,
  OrganizedPageItem,
  sanitizeOrganizedFileName,
} from '../utils/pdfOrganizer';
import { useLanguage } from '../context/LanguageContext';

interface OrganizePdfToolProps {
  onBack: (id: ToolId) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const OrganizePdfTool: React.FC<OrganizePdfToolProps> = ({ onBack, onToast }) => {
  const { language } = useLanguage();
  const isKm = language === 'km';

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pages, setPages] = useState<OrganizedPageItem[]>([]);
  const [isLoadingPages, setIsLoadingPages] = useState(false);
  const [loadPercent, setLoadPercent] = useState(0);
  const [loadStatus, setLoadStatus] = useState('');

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [savePercent, setSavePercent] = useState(0);
  const [saveStatus, setSaveStatus] = useState('');

  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [savedStats, setSavedStats] = useState<{
    pageCount: number;
    outputSize: number;
    rotatedCount: number;
    reordered: boolean;
  } | null>(null);

  const [outputFileName, setOutputFileName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (downloadUrl) {
        URL.revokeObjectURL(downloadUrl);
      }
    };
  }, [downloadUrl]);

  useEffect(() => {
    if (!isModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalOpen]);

  const sanitizedFileName = useMemo(
    () => sanitizeOrganizedFileName(outputFileName),
    [outputFileName]
  );
  const isFileNameValid = sanitizedFileName.length > 0;

  const rotatedCount = useMemo(
    () => pages.filter((p) => normalizeRotation(p.rotationDelta) !== 0).length,
    [pages]
  );

  const isReordered = useMemo(
    () => pages.some((p, idx) => p.originalPageIndex !== idx),
    [pages]
  );

  const hasChanges = rotatedCount > 0 || isReordered;

  const clearSavedOutput = () => {
    if (downloadUrl) {
      URL.revokeObjectURL(downloadUrl);
    }
    setDownloadUrl(null);
    setSavedStats(null);
    setIsModalOpen(false);
    setNameTouched(false);
    setSavePercent(0);
    setSaveStatus('');
  };

  const handleFileSelected = async (file: File) => {
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      onToast(
        isKm ? 'សូមជ្រើសរើសឯកសារ PDF ដែលត្រឹមត្រូវ។' : 'Please select a valid PDF file.',
        true
      );
      return;
    }

    clearSavedOutput();
    setSelectedFile(file);
    setPages([]);
    setIsLoadingPages(true);
    setLoadPercent(5);
    setLoadStatus(isKm ? 'កំពុងផ្ទុកទំព័រ PDF...' : 'Loading PDF pages...');

    const baseName = file.name.replace(/\.pdf$/i, '').trim() || 'document';
    setOutputFileName(`${baseName}-organized`);

    try {
      const buffer = await file.arrayBuffer();
      const loadedPages = await loadPdfPageThumbnails(buffer, {
        onProgress: (percent, status) => {
          setLoadPercent(percent);
          setLoadStatus(status);
        },
      });
      setPages(loadedPages);
      onToast(
        isKm
          ? `បានផ្ទុក ${loadedPages.length} ទំព័ររួចរាល់សម្រាប់រៀបចំ!`
          : `Loaded ${loadedPages.length} ${loadedPages.length === 1 ? 'page' : 'pages'} ready to organize!`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load PDF pages.';
      setSelectedFile(null);
      setPages([]);
      onToast(msg, true);
    } finally {
      setIsLoadingPages(false);
      setLoadPercent(0);
      setLoadStatus('');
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

  const handleResetAll = () => {
    clearSavedOutput();
    setSelectedFile(null);
    setPages([]);
    setOutputFileName('');
    setIsLoadingPages(false);
    setIsSaving(false);
    setDraggedIndex(null);
    setDragOverIndex(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRotatePage = (pageId: string, delta: number) => {
    clearSavedOutput();
    setPages((prev) =>
      prev.map((item) =>
        item.id === pageId
          ? { ...item, rotationDelta: normalizeRotation(item.rotationDelta + delta) }
          : item
      )
    );
  };

  const handleRotateAll = (delta: number) => {
    clearSavedOutput();
    setPages((prev) =>
      prev.map((item) => ({
        ...item,
        rotationDelta: normalizeRotation(item.rotationDelta + delta),
      }))
    );
    onToast(
      delta > 0
        ? isKm
          ? 'បានបង្វិលគ្រប់ទំព័រទៅស្តាំ 90°'
          : 'Rotated all pages 90° right.'
        : isKm
        ? 'បានបង្វិលគ្រប់ទំព័រទៅឆ្វេង 90°'
        : 'Rotated all pages 90° left.'
    );
  };

  const handleReverseOrder = () => {
    if (pages.length < 2) return;
    clearSavedOutput();
    setPages((prev) => [...prev].reverse());
    onToast(isKm ? 'បានត្រឡប់លំដាប់ទំព័រទាំងអស់!' : 'Reversed page order.');
  };

  const handleResetOrderAndRotation = () => {
    clearSavedOutput();
    setPages((prev) =>
      [...prev]
        .sort((a, b) => a.originalPageIndex - b.originalPageIndex)
        .map((item) => ({ ...item, rotationDelta: 0 }))
    );
    onToast(
      isKm
        ? 'បានកំណត់លំដាប់ និងការបង្វិលឡើងវិញ!'
        : 'Reset order and rotation to original.'
    );
  };

  const handleMovePage = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= pages.length || fromIndex === toIndex) return;
    clearSavedOutput();
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleItemDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    if (isSaving) return;
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleItemDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (draggedIndex !== null && draggedIndex !== index && dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleItemDragLeave = (index: number) => {
    if (dragOverIndex === index) {
      setDragOverIndex(null);
    }
  };

  const handleItemDrop = (e: React.DragEvent<HTMLDivElement>, targetIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }
    handleMovePage(draggedIndex, targetIndex);
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleItemDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleExportPdf = async () => {
    if (!selectedFile || pages.length === 0) return;

    clearSavedOutput();
    setIsSaving(true);
    setSavePercent(5);
    setSaveStatus(isKm ? 'កំពុងរៀបចំឯកសារ PDF...' : 'Preparing organized PDF...');

    try {
      const bytes = await selectedFile.arrayBuffer();
      const operations = pages.map((p) => ({
        originalPageIndex: p.originalPageIndex,
        rotationDelta: p.rotationDelta,
      }));

      const result = await exportOrganizedPdf(bytes, operations, {
        onProgress: (percent, status) => {
          setSavePercent(percent);
          setSaveStatus(status);
        },
      });

      const exactBuffer = result.pdfBytes.buffer.slice(
        result.pdfBytes.byteOffset,
        result.pdfBytes.byteOffset + result.pdfBytes.byteLength
      );
      const blob = new Blob([exactBuffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      setDownloadUrl(url);
      setSavedStats({
        pageCount: result.pageCount,
        outputSize: result.outputSize,
        rotatedCount,
        reordered: isReordered,
      });
      setIsModalOpen(true);

      onToast(
        isKm
          ? 'រៀបចំឯកសារ PDF រួចរាល់!'
          : 'Your organized PDF is ready to download!'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to organize PDF.';
      onToast(msg, true);
      setSavePercent(0);
      setSaveStatus('');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isFileNameValid) {
      e.preventDefault();
      setNameTouched(true);
      onToast(
        isKm
          ? 'សូមដាក់ឈ្មោះឯកសារ PDF មុននឹងទាញយក។'
          : 'Please enter a file name before downloading.',
        true
      );
      return;
    }
    onToast(
      isKm
        ? `កំពុងទាញយក "${sanitizedFileName}"...`
        : `Downloading "${sanitizedFileName}"...`
    );
    setTimeout(() => {
      setIsModalOpen(false);
    }, 150);
  };

  return (
    <div id="organize-pdf-tool-container" className="max-w-6xl mx-auto space-y-6 animate-in fade-in duration-200">
      {/* Back button */}
      <button
        id="btn-organize-back-to-home"
        type="button"
        onClick={() => onBack('home')}
        className="inline-flex items-center space-x-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>{isKm ? 'ត្រឡប់ទៅឧបករណ៍ទាំងអស់' : 'Back to All Tools'}</span>
      </button>

      {/* Header card */}
      <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <LayoutGrid className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                {isKm ? 'រៀបចំ PDF (Organize PDF)' : 'Organize PDF'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                {isKm
                  ? 'អូសទាញដើម្បីរៀបចំលំដាប់ទំព័រឡើងវិញ និងបង្វិលទំព័រនីមួយៗ ឬទាំងអស់ដោយរក្សាគុណភាពដើម 100%'
                  : 'Drag and drop to reorder pages and rotate individual or all pages with 100% lossless quality'}
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900/50">
            {isKm ? 'រៀបចំ & បង្វិល' : 'Reorder & Rotate'}
          </span>
        </div>
      </div>

      {/* Main interactive card */}
      <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-700/80 shadow-xs space-y-6">
        {!selectedFile ? (
          <div
            id="organize-dropzone"
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-amber-500 dark:hover:border-amber-500 transition-all rounded-3xl p-8 sm:p-10 text-center cursor-pointer bg-slate-50/50 dark:bg-slate-900/40 hover:bg-amber-50/20 dark:hover:bg-amber-950/20 group"
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
              <UploadCloud className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {isKm
                ? 'ចុចដើម្បីបង្ហោះ ឬអូសទម្លាក់ឯកសារ PDF នៅទីនេះ'
                : 'Click to upload or drag & drop a PDF file'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isKm
                ? 'បង្ហាញរូបភាពគំរូទំព័រទាំងអស់ \u2022 100% លើឧបករណ៍របស់អ្នក'
                : 'Visual page previews \u2022 100% Client-Side Privacy'}
            </p>
            <input
              id="organize-file-input"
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
          <div className="space-y-5">
            {/* Uploaded File Bar */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {selectedFile.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>{formatBytes(selectedFile.size)}</span>
                    {pages.length > 0 && (
                      <>
                        <span>&bull;</span>
                        <span className="font-bold text-amber-600 dark:text-amber-400">
                          {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                        </span>
                      </>
                    )}
                    {rotatedCount > 0 && (
                      <>
                        <span>&bull;</span>
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          {isKm ? `បានបង្វិល ${rotatedCount}` : `${rotatedCount} rotated`}
                        </span>
                      </>
                    )}
                    {isReordered && (
                      <>
                        <span>&bull;</span>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {isKm ? 'បានប្ដូរលំដាប់' : 'Reordered'}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <button
                id="btn-organize-change-file"
                type="button"
                disabled={isLoadingPages || isSaving}
                onClick={handleResetAll}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isKm ? 'ប្ដូរឯកសារ' : 'Change PDF'}</span>
              </button>
            </div>

            {/* Loading previews progress */}
            {isLoadingPages && (
              <div
                id="organize-loading-progress"
                className="space-y-2 p-6 bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-900/50"
              >
                <div className="flex justify-between items-center text-xs font-bold text-amber-900 dark:text-amber-200">
                  <div className="flex items-center space-x-2">
                    <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                    <span>{loadStatus || 'Generating page previews...'}</span>
                  </div>
                  <span>{loadPercent}%</span>
                </div>
                <div className="w-full bg-amber-200 dark:bg-amber-900/50 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-amber-500 to-orange-500 h-full transition-all duration-300 rounded-full"
                    style={{ width: `${loadPercent}%` }}
                  />
                </div>
              </div>
            )}

            {/* Bulk toolbar + Grid */}
            {pages.length > 0 && !isLoadingPages && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700/60">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      id="btn-rotate-all-left"
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRotateAll(-90)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700/70 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-300 text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isKm ? 'បង្វិលឆ្វេងទាំងអស់' : 'Rotate All Left'}</span>
                    </button>
                    <button
                      id="btn-rotate-all-right"
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleRotateAll(90)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700/70 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-300 text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{isKm ? 'បង្វិលស្តាំទាំងអស់' : 'Rotate All Right'}</span>
                    </button>
                    {pages.length > 1 && (
                      <button
                        id="btn-reverse-pages"
                        type="button"
                        disabled={isSaving}
                        onClick={handleReverseOrder}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700/70 hover:bg-amber-100 dark:hover:bg-amber-950/60 text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-300 text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        <span>{isKm ? 'ត្រឡប់លំដាប់' : 'Reverse Order'}</span>
                      </button>
                    )}
                  </div>

                  <button
                    id="btn-reset-organize"
                    type="button"
                    disabled={!hasChanges || isSaving}
                    onClick={handleResetOrderAndRotation}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isKm ? 'កំណត់ដើមវិញ' : 'Reset All'}
                  </button>
                </div>

                {/* Drag hint */}
                <div className="flex items-center space-x-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-amber-50/60 dark:bg-amber-950/30 px-3 py-2 rounded-xl border border-amber-100 dark:border-amber-900/40">
                  <GripVertical className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    {isKm ? (
                      <>
                        <strong>អូសទម្លាក់</strong> កាតទំព័រដើម្បីប្ដូរលំដាប់ ឬប្រើប៊ូតុងព្រួញ។ ប្រើប៊ូតុងបង្វិលដើម្បីបង្វិលទំព័រ 90°។
                      </>
                    ) : (
                      <>
                        <strong>Drag and drop</strong> page cards to reorder them, or use the arrow buttons. Rotate any page in 90° steps.
                      </>
                    )}
                  </span>
                </div>

                {/* Visual Page Thumbnail Grid */}
                <div
                  id="organize-pages-grid"
                  className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4"
                >
                  {pages.map((page, index) => {
                    const isDragged = draggedIndex === index;
                    const isOver = dragOverIndex === index && draggedIndex !== index;
                    const rot = normalizeRotation(page.rotationDelta);
                    const movedFromOrig = page.originalPageIndex !== index;

                    return (
                      <div
                        key={page.id}
                        id={`organize-page-card-${index}`}
                        draggable={!isSaving}
                        onDragStart={(e) => handleItemDragStart(e, index)}
                        onDragOver={(e) => handleItemDragOver(e, index)}
                        onDragLeave={() => handleItemDragLeave(index)}
                        onDrop={(e) => handleItemDrop(e, index)}
                        onDragEnd={handleItemDragEnd}
                        className={`group relative rounded-2xl p-3 flex flex-col justify-between space-y-2.5 transition-all select-none ${
                          isDragged
                            ? 'opacity-40 border-2 border-dashed border-amber-500 bg-amber-50/40 dark:bg-amber-950/30 scale-[0.97]'
                            : isOver
                            ? 'border-2 border-amber-500 bg-amber-100/70 dark:bg-amber-900/40 ring-2 ring-amber-500/30 shadow-lg scale-[1.02]'
                            : 'bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 hover:border-amber-400 dark:hover:border-amber-600/80 hover:shadow-md cursor-grab active:cursor-grabbing'
                        }`}
                      >
                        {/* Top badges */}
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-slate-900/85 dark:bg-slate-700 text-white text-[11px] font-black">
                            <span>{index + 1}</span>
                          </span>

                          <div className="flex items-center gap-1">
                            {rot !== 0 && (
                              <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                {rot}°
                              </span>
                            )}
                            {movedFromOrig && (
                              <span
                                className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                                title={`Original page #${page.originalPageNumber}`}
                              >
                                #{page.originalPageNumber}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Thumbnail preview frame (square container so rotated portrait/landscape pages never clip) */}
                        <div className="relative w-full aspect-[3/4] rounded-xl bg-white dark:bg-slate-950 border border-slate-200/80 dark:border-slate-700/60 overflow-hidden flex items-center justify-center p-2">
                          <img
                            src={page.thumbnailUrl}
                            alt={`Page ${page.originalPageNumber}`}
                            draggable={false}
                            style={{ transform: `rotate(${rot}deg)` }}
                            className={`object-contain rounded-xs shadow-xs transition-transform duration-200 pointer-events-none ${
                              rot === 90 || rot === 270
                                ? 'max-w-[125%] max-h-[75%]'
                                : 'max-w-full max-h-full'
                            }`}
                          />
                        </div>

                        {/* Card Controls: Rotate & Reorder */}
                        <div
                          className="flex items-center justify-between gap-1 pt-0.5"
                          onMouseDown={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-1">
                            <button
                              id={`btn-move-left-${index}`}
                              type="button"
                              disabled={index === 0 || isSaving}
                              onClick={() => handleMovePage(index, index - 1)}
                              title={isKm ? 'ផ្លាស់ទីទៅឆ្វេង' : 'Move left'}
                              aria-label={`Move page ${index + 1} left`}
                              className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              id={`btn-move-right-${index}`}
                              type="button"
                              disabled={index === pages.length - 1 || isSaving}
                              onClick={() => handleMovePage(index, index + 1)}
                              title={isKm ? 'ផ្លាស់ទីទៅស្តាំ' : 'Move right'}
                              aria-label={`Move page ${index + 1} right`}
                              className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              id={`btn-rotate-left-${index}`}
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleRotatePage(page.id, -90)}
                              title={isKm ? 'បង្វិលឆ្វេង 90°' : 'Rotate left 90°'}
                              aria-label={`Rotate page ${index + 1} left`}
                              className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition disabled:opacity-40 cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              id={`btn-rotate-right-${index}`}
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleRotatePage(page.id, 90)}
                              title={isKm ? 'បង្វិលស្តាំ 90°' : 'Rotate right 90°'}
                              aria-label={`Rotate page ${index + 1} right`}
                              className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition disabled:opacity-40 cursor-pointer"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Saving progress */}
                {isSaving && (
                  <div
                    id="organize-save-progress"
                    className="space-y-2 p-5 bg-amber-50 dark:bg-amber-950/30 rounded-2xl border border-amber-200 dark:border-amber-900/50"
                  >
                    <div className="flex justify-between items-center text-xs font-bold text-amber-900 dark:text-amber-200">
                      <div className="flex items-center space-x-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                        <span>{saveStatus || 'Saving organized PDF...'}</span>
                      </div>
                      <span>{savePercent}%</span>
                    </div>
                    <div className="w-full bg-amber-200 dark:bg-amber-900/50 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-amber-500 to-orange-500 h-full transition-all duration-300 rounded-full"
                        style={{ width: `${savePercent}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Primary Save Action */}
                <button
                  id="btn-organize-save-action"
                  type="button"
                  disabled={isSaving || pages.length === 0}
                  onClick={handleExportPdf}
                  className="w-full py-4 px-6 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-2xl font-bold text-sm shadow-lg shadow-amber-500/25 flex items-center justify-center space-x-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isKm ? 'កំពុងរក្សាទុក PDF...' : 'Saving Organized PDF...'}</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>
                        {isKm
                          ? `រក្សាទុក PDF ដែលបានរៀបចំ (${pages.length} ទំព័រ)`
                          : `Save Organized PDF (${pages.length} ${
                              pages.length === 1 ? 'Page' : 'Pages'
                            })`}
                      </span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Download Popup Modal (smooth GPU-composited dimmed backdrop, no blur) */}
      <AnimatePresence>
        {isModalOpen && downloadUrl && savedStats && !isSaving && (
          <motion.div
            key="organize-success-modal"
            id="organize-success-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="organize-success-modal-title"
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
              onClick={() => setIsModalOpen(false)}
              className="fixed inset-0 bg-slate-900/55 will-change-[opacity]"
            />

            <motion.div
              id="organize-success-card"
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
                id="btn-close-organize-modal"
                type="button"
                onClick={() => setIsModalOpen(false)}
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
                    id="organize-success-modal-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    {isKm ? 'រៀបចំឯកសារ PDF រួចរាល់!' : 'Your Organized PDF Is Ready!'}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {savedStats.pageCount} {savedStats.pageCount === 1 ? 'page' : 'pages'} &bull;{' '}
                    {formatBytes(savedStats.outputSize)}
                    {savedStats.rotatedCount > 0 &&
                      ` \u2022 ${savedStats.rotatedCount} rotated`}
                    {savedStats.reordered && ' \u2022 reordered'}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="organize-output-filename-input"
                  className="flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-200"
                >
                  <span>{isKm ? 'ឈ្មោះឯកសារ PDF ថ្មី' : 'Output File Name'}</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    id="organize-output-filename-input"
                    type="text"
                    value={outputFileName}
                    onChange={(e) => {
                      setOutputFileName(e.target.value);
                      if (!nameTouched) setNameTouched(true);
                    }}
                    onBlur={() => setNameTouched(true)}
                    placeholder="organized-document"
                    autoFocus
                    className={`w-full pl-4 pr-14 py-3 bg-slate-50 dark:bg-slate-900 border rounded-2xl text-sm font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 transition ${
                      nameTouched && !isFileNameValid
                        ? 'border-rose-400 dark:border-rose-500 focus:ring-rose-500/40'
                        : 'border-emerald-400 dark:border-emerald-500 focus:ring-emerald-500/40'
                    }`}
                  />
                  <span className="absolute right-4 text-xs font-bold text-slate-400 dark:text-slate-500 pointer-events-none select-none">
                    .pdf
                  </span>
                </div>
              </div>

              <div className="flex">
                <a
                  id="btn-download-organized-pdf"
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
                        ? `ទាញយក (${formatBytes(savedStats.outputSize)})`
                        : `Download (${formatBytes(savedStats.outputSize)})`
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
