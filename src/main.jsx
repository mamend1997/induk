import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  ArcElement, BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import JSZip from "jszip";
import { Bar, Doughnut } from "react-chartjs-2";
import {
  addDoc, collection, deleteField, doc, getDocsFromServer, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch,
} from "firebase/firestore";
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from "firebase/auth";
import { getBlob, ref } from "firebase/storage";
import {
  Album, Archive, ArrowDownToLine, ArrowLeft, ArrowRight, ArrowLeftRight, BarChart3, BookOpen, Building2, CalendarDays, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, ClipboardList, Eye, EyeOff, Filter, GraduationCap,
  ImagePlus, Info, KeyRound, LayoutDashboard, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Pencil, Plus, RotateCcw, Save, Search, Settings,
  Printer, Trash2, Upload, UserCog, UserRound, Users, X,
} from "lucide-react";
import { auth, db, isFirebaseConfigured, storage } from "./firebase";
import { photoStorageBlobRequest, photoStorageRequest, uploadPhotoToR2 } from "./photo-storage";
import { adminRequest } from "./admin";
import { parseAppRoute, routeForPage } from "./routes";
import { getPortraitCropRect } from "./photo-crop";
import { OPTIONAL_STUDENT_FIELD_GROUPS, STUDENT_TEMPLATE_FIELDS } from "./student-fields";
import {
  academicYearForDate, aggregateGradesByStudentSubject, attendanceSemesterForDate, average, buildDailyAttendanceSummary, buildGradeCoverageSummary, buildStudentReports, compareClassThenName, createStudentResolver, filterAttendanceByYear, filterByYear, getCalendarDays,
  getClassesForYear, getDashboardSubjectLabel, getStudentProfileValidationError, getSubjectsForClassLevel, hasAcademicYearDateOverlap, isActiveStudent, isNextAcademicYear, isOperationalDataEmpty, isStudentComplete, isStudentInFinalGrade, isValidAcademicYear, isValidAcademicYearRange, isValidIsoDate, isValidNumericField, isValidScoreInput, parseScoreInput, planStudentRollover, reconcileImportedStudentClasses,
  getActiveTeacherNames, getAvailableYears, getClassGradeLevels, getStudentPhotoRecords, getStudentRecordsToRename, getStudentsForAcademicYear, recordBelongsToStudent, resolveStudentForRecord, formatDateId, SCHOOL_EDUCATION_LEVELS, semesterDraftScore,
  semesterPrimaryRecord, semesterSubjectAverage, getStudentGradeHistory, getStudentSemesterExamGrades, excludeTransferredExitedAndAlumniPhotos,
} from "./data";
import "./styles.css";

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend, ChartDataLabels);

const SCHOOL = "SD Muhammadiyah Cimanggu";
const SCHOOL_NAME_STORAGE_KEY = "buku-induk-digital.namaSekolah";
const DEFAULT_SCHOOL_IDENTITY = {
  namaSekolah: SCHOOL, jenjangPendidikan: "SD", npsn: "", alamat: "", namaKepalaSekolah: "", nip: "", logoData: "",
  dashboardWelcomeImage: "",
  dashboardWelcomeTitle: "Selamat Datang",
  dashboardWelcomeMessage: "",
};
function getCachedSchoolIdentity() {
  try {
    const namaSekolah = window.localStorage.getItem(SCHOOL_NAME_STORAGE_KEY)?.trim();
    return { ...DEFAULT_SCHOOL_IDENTITY, ...(namaSekolah ? { namaSekolah } : {}) };
  } catch (error) {
    console.warn("Nama sekolah lokal tidak dapat dibaca.", error);
    return DEFAULT_SCHOOL_IDENTITY;
  }
}
function cacheSchoolName(namaSekolah) {
  try {
    window.localStorage.setItem(SCHOOL_NAME_STORAGE_KEY, namaSekolah);
  } catch (error) {
    console.warn("Nama sekolah lokal tidak dapat disimpan.", error);
  }
}
const DEFAULT_ACADEMIC_YEAR = "2025/2026";
const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const WEEKDAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const NAV_ITEMS = [
  ["dashboard", "Dashboard", LayoutDashboard],
  ["siswa", "Data Siswa", Users],
  ["alumni", "Data Alumni", GraduationCap],
  ["absensi", "Absensi", CalendarDays],
  ["buku", "Buku Induk", BookOpen],
  ["nilai", "Nilai Ujian", ClipboardList],
  ["foto", "Foto Semester", Album],
  ["laporan", "Laporan", BarChart3],
  ["pengaturan", "Pengaturan", Settings],
];
const COLORS = ["#2563eb", "#10b981", "#f59e0b", "#8b5cf6", "#06b6d4"];
const emptyData = { siswa: [], alumni: [], nilai: [], foto: [], absensi: [], penempatan_siswa: [], riwayat_siswa: [] };
const DATA_COLLECTIONS = Object.keys(emptyData);
const MANAGEMENT_SNAPSHOTS = ["kelas", "tahun_pelajaran", "tahunAktif"];
const demoData = {
  siswa: [
    { id: "demo-student-1", nis: "9000000001", nama: "Contoh Ahmad Pratama", kelas: "VI A", jenis_kelamin: "Laki-laki", tempat_lahir: "Cilacap", tanggal_lahir: "2014-08-12", nama_wali: "Budi Pratama", no_hp_wali: "0800000001" },
    { id: "demo-student-2", nis: "9000000002", nama: "Contoh Aisyah Putri", kelas: "VI B", jenis_kelamin: "Perempuan", tempat_lahir: "Banyumas", tanggal_lahir: "2014-11-03", nama_wali: "Siti Aminah", no_hp_wali: "0800000002" },
  ],
  alumni: [],
  nilai: [
    { id: "demo-grade-1", studentId: "demo-student-1", siswa: "Contoh Ahmad Pratama", mata_pelajaran: "Matematika", jenis_nilai: "Ujian Semester", nilai: 92, semester: "Semester 1 (2025/2026)", tahunPelajaran: "2025/2026" },
    { id: "demo-grade-2", studentId: "demo-student-1", siswa: "Contoh Ahmad Pratama", mata_pelajaran: "Bahasa Indonesia", jenis_nilai: "Ujian Semester", nilai: 90, semester: "Semester 1 (2025/2026)", tahunPelajaran: "2025/2026" },
    { id: "demo-grade-3", studentId: "demo-student-1", siswa: "Contoh Ahmad Pratama", mata_pelajaran: "IPA", jenis_nilai: "Ujian Semester", nilai: 91, semester: "Semester 2 (2025/2026)", tahunPelajaran: "2025/2026" },
    { id: "demo-grade-4", studentId: "demo-student-2", siswa: "Contoh Aisyah Putri", mata_pelajaran: "Matematika", jenis_nilai: "Ujian Semester", nilai: 86, semester: "Semester 1 (2025/2026)", tahunPelajaran: "2025/2026" },
    { id: "demo-grade-5", studentId: "demo-student-2", siswa: "Contoh Aisyah Putri", mata_pelajaran: "Bahasa Indonesia", jenis_nilai: "Ujian Semester", nilai: 89, semester: "Semester 2 (2025/2026)", tahunPelajaran: "2025/2026" },
  ],
  foto: [],
  absensi: [
    { id: "demo-attendance-1", studentId: "demo-student-1", siswa: "Contoh Ahmad Pratama", kelas: "VI A", tanggal: "2025-08-04", status: "Hadir" },
    { id: "demo-attendance-2", studentId: "demo-student-2", siswa: "Contoh Aisyah Putri", kelas: "VI B", tanggal: "2025-08-04", status: "Izin" },
  ],
};
const makeSemester = (semester, year) => `Semester ${semester} (${year})`;
const yearClassDocumentId = (year, name) => `kelas-${year.replace("/", "-")}-${encodeURIComponent(name)}`;
const graduateDocumentId = (year, studentId) => `alumni-${year.replace("/", "-")}-${studentId}`;
const placementDocumentId = (year, studentId) => `${year.replace("/", "-")}-${studentId}`;
const displaySemester = (semester) => semester?.replace(/\s*\(.+$/, "") || "Semester";
const formatNumber = (value) => Number(value || 0).toLocaleString("id-ID", { maximumFractionDigits: 1 });
const formatScore = (value) => Number(value || 0).toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const getError = (error) => error?.message || "Terjadi kesalahan. Silakan coba lagi.";
const toLocalIsoDate = (value) => {
  if (value === null || value === undefined || value === "") return "";
  const date = value && typeof value.toDate === "function"
    ? value.toDate()
    : value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const getGradeSaveError = (error) => error?.code === "permission-denied"
  ? "Firestore menolak penyimpanan nilai. Pastikan firestore.rules terbaru sudah dipublikasikan, akun staf aktif, dan Guru ditugaskan ke kelas serta mata pelajaran yang dipilih."
  : getError(error);
const recordStudentName = (record, students) => resolveStudentForRecord(record, students)?.nama || record.siswa || "—";
async function downloadExcel(filename, rows, sheetName) {
  const { createExcelBuffer } = await import("./excel.js");
  const buffer = await createExcelBuffer(rows, sheetName);
  downloadExcelBuffer(filename, buffer);
}
function downloadExcelBuffer(filename, buffer) {
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const photoUrlCache = new Map();
const signedPhotoUrlCache = new Map();
const pendingPhotoUrls = new Map();
let photoCacheGeneration = 0;
const isFirebaseDownloadUrl = (value) => {
  try { return new URL(value).hostname === "firebasestorage.googleapis.com"; }
  catch { return false; }
};
const isExternalPhotoUrl = (value) => {
  try { return new URL(value).protocol === "https:" && !isFirebaseDownloadUrl(value); }
  catch { return false; }
};
const clearPhotoUrlCache = () => {
  photoCacheGeneration += 1;
  photoUrlCache.forEach((url) => URL.revokeObjectURL(url));
  photoUrlCache.clear();
  signedPhotoUrlCache.clear();
  pendingPhotoUrls.clear();
};
async function getPhotoSource(photo) {
  if (photo?.storageProvider === "r2") {
    if (!photo.id) throw new Error("ID foto R2 tidak tersedia.");
    const cached = signedPhotoUrlCache.get(photo.id);
    if (cached && cached.expiresAt > Date.now() + 30000) return cached.url;
    const pendingKey = `r2:${photo.id}`;
    let pending = pendingPhotoUrls.get(pendingKey);
    if (!pending) {
      const generation = photoCacheGeneration;
      pending = photoStorageRequest("read", { photoId: photo.id }).then(({ url, expiresIn }) => {
        if (generation !== photoCacheGeneration) return "";
        signedPhotoUrlCache.set(photo.id, { url, expiresAt: Date.now() + expiresIn * 1000 });
        return url;
      }).finally(() => {
        if (pendingPhotoUrls.get(pendingKey) === pending) pendingPhotoUrls.delete(pendingKey);
      });
      pendingPhotoUrls.set(pendingKey, pending);
    }
    return pending;
  }
  if (!photo?.storagePath) return isExternalPhotoUrl(photo?.url) ? photo.url : "";
  if (!storage) throw new Error("Foto lama berada di Firebase Storage, tetapi bucket Firebase belum dikonfigurasi.");
  const cachedUrl = photoUrlCache.get(photo.storagePath);
  if (cachedUrl) return cachedUrl;
  const pendingKey = `firebase:${photo.storagePath}`;
  let pending = pendingPhotoUrls.get(pendingKey);
  if (!pending) {
    const generation = photoCacheGeneration;
    pending = getBlob(ref(storage, photo.storagePath)).then((blob) => {
      const url = URL.createObjectURL(blob);
      if (generation !== photoCacheGeneration) {
        URL.revokeObjectURL(url);
        return "";
      }
      photoUrlCache.set(photo.storagePath, url);
      return url;
    }).finally(() => {
      if (pendingPhotoUrls.get(pendingKey) === pending) pendingPhotoUrls.delete(pendingKey);
    });
    pendingPhotoUrls.set(pendingKey, pending);
  }
  return pending;
}
function usePhotoSource(photo) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);
  const storagePath = photo?.storagePath || "";
  const photoId = photo?.id || "";
  const storageProvider = photo?.storageProvider || "";
  const externalUrl = isExternalPhotoUrl(photo?.url) ? photo.url : "";
  useEffect(() => {
    let active = true;
    setSource("");
    setFailed(false);
    if (!storagePath && !externalUrl) {
      setFailed(true);
      return () => { active = false; };
    }
    getPhotoSource({ id: photoId, storagePath, storageProvider, url: externalUrl }).then((url) => {
      if (active) setSource(url);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [storagePath, photoId, storageProvider, externalUrl]);
  return { source, failed, setFailed };
}
function PhotoImage({ photo, alt, className = "", fallback = null }) {
  const { source, failed, setFailed } = usePhotoSource(photo);
  if (source && !failed) return <img className={className} src={source} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
  if (failed) return fallback || <span className="photo-state" role="img" aria-label={`${alt}: tidak dapat dimuat`}>Foto tidak dapat dimuat</span>;
  return <span className={`photo-state photo-loading-skeleton ${className}`} role="img" aria-label={`Memuat ${alt}`} />;
}
function StudentPhotoAvatar({ name, photo, src = "", className = "" }) {
  const { source, failed, setFailed } = usePhotoSource(photo);
  const [directFailed, setDirectFailed] = useState(false);
  useEffect(() => setDirectFailed(false), [src]);
  const imageSource = src && !directFailed ? src : !failed ? source : "";
  return <div className={`avatar ${className}`}>{imageSource
    ? <img src={imageSource} alt="" loading="lazy" onError={() => src ? setDirectFailed(true) : setFailed(true)} />
    : name?.slice(0, 1) || <UserRound size={14} />}</div>;
}
function UserPhotoAvatar({ name, src, className = "" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <div className={`avatar ${className}`}>{src && !failed
    ? <img src={src} alt="" onError={() => setFailed(true)} />
    : name?.slice(0, 1) || <UserRound size={14} />}</div>;
}
function PhotoAnchor({ photo, className = "", children, ...props }) {
  const { source } = usePhotoSource(photo);
  return <a className={className} href={source || undefined} onClick={(event) => { if (!source) event.preventDefault(); }} {...props}>{children}</a>;
}

function PhotoPreviewModal({ photo, onClose }) {
  const { source, failed, setFailed } = usePhotoSource(photo);
  return <Modal title={`Pratinjau Foto${photo?.semester ? ` · ${displaySemester(photo.semester)}` : ""}`} onClose={onClose} wide>
    <div className="photo-preview-modal-body">
      {source && !failed
        ? <img src={source} alt="Pratinjau foto" onError={() => setFailed(true)} />
        : <div className="photo-preview-empty">{failed ? "Foto tidak dapat dimuat." : "Memuat foto..."}</div>}
    </div>
    <footer className="modal-foot"><button type="button" className="button button-primary" onClick={onClose}>Tutup</button></footer>
  </Modal>;
}

function Toast({ message, type }) {
  if (!message) return null;
  return createPortal(
    <div className={`toast ${type || ""}`} role="status"><Check size={16} />{message}</div>,
    document.body,
  );
}

function Modal({ title, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop">
      <section className={`modal ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head"><div><h2>{title}</h2></div><button className="icon-btn" onClick={onClose} aria-label="Tutup"><X size={19} /></button></header>
        {children}
      </section>
    </div>,
    document.body,
  );
}

function MonthPicker({ value, onChange, ariaLabel = "Pilih bulan" }) {
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(value ? Number(value.slice(0, 4)) : new Date().getFullYear());
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);
  const selectedMonth = value ? Number(value.slice(5, 7)) - 1 : -1;
  const label = value ? `${MONTH_NAMES[selectedMonth]} ${value.slice(0, 4)}` : "Pilih bulan";
  return <div ref={rootRef} className="month-picker">
    <button ref={triggerRef} type="button" className="field month-picker-trigger" aria-label={ariaLabel} aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      <span>{label}</span><CalendarDays size={16} />
    </button>
    {open && <div className="month-picker-menu" role="dialog" aria-label={ariaLabel}>
      <div className="month-picker-heading">
        <button type="button" className="date-nav-button" aria-label="Tahun sebelumnya" onClick={() => setViewYear((year) => year - 1)}><ChevronLeft size={16} /></button>
        <b>{viewYear}</b>
        <button type="button" className="date-nav-button" aria-label="Tahun berikutnya" onClick={() => setViewYear((year) => year + 1)}><ChevronRight size={16} /></button>
      </div>
      <div className="month-picker-grid">
        {MONTH_NAMES.map((month, index) => <button type="button" key={month} className={value === `${viewYear}-${String(index + 1).padStart(2, "0")}` ? "selected" : ""} onClick={() => {
          onChange({ target: { value: `${viewYear}-${String(index + 1).padStart(2, "0")}` } });
          setOpen(false);
          triggerRef.current?.focus();
        }}>{month.slice(0, 3)}</button>)}
      </div>
    </div>}
  </div>;
}

function CustomSelect({ value, onChange, options, placeholder = "Pilih...", className = "", menuClassName = "", ariaLabel, required = false, disabled = false, searchable = false, preferBelow = false }) {
  const listboxId = useId();
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const optionRefs = useRef([]);
  const focusPending = useRef(false);
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const normalizedOptions = options.map((option) => typeof option === "string"
    ? { value: option, label: option }
    : option);
  const visibleOptions = normalizedOptions.filter((option) => !searchable
    || String(option.label).toLocaleLowerCase().includes(searchTerm.trim().toLocaleLowerCase()));
  const selectedIndex = normalizedOptions.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? normalizedOptions[selectedIndex] : null;
  const visibleSelectedIndex = visibleOptions.findIndex((option) => option.value === value);
  const isField = className.split(/\s+/).includes("field");
  const wrapperClassName = className.split(/\s+/).filter((name) => name && name !== "field").join(" ");
  const enabledIndices = visibleOptions.reduce((indices, option, index) => {
    if (!option.disabled) indices.push(index);
    return indices;
  }, []);
  const initialFocusIndex = visibleSelectedIndex >= 0 && !visibleOptions[visibleSelectedIndex]?.disabled
    ? visibleSelectedIndex
    : enabledIndices[0];

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const bounds = triggerRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const maxHeight = Math.min(280, window.innerHeight * 0.45);
      const spaceBelow = window.innerHeight - bounds.bottom - 12;
      const spaceAbove = bounds.top - 12;
      const openAbove = preferBelow
        ? false
        : spaceBelow < Math.min(180, maxHeight) && spaceAbove > spaceBelow;
      const availableHeight = Math.max(80, Math.min(maxHeight, openAbove ? spaceAbove : spaceBelow));
      const width = Math.min(Math.max(bounds.width, 180), window.innerWidth - 24);
      setMenuPosition({
        top: openAbove ? Math.max(8, bounds.top - availableHeight - 6) : bounds.bottom + 5,
        left: Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12)),
        width,
        maxHeight: availableHeight,
      });
    };
    const closeOutside = (event) => {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    updatePosition();
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open || !menuPosition) return undefined;
    if (!focusPending.current) return undefined;
    focusPending.current = false;
    const focusFrame = window.requestAnimationFrame(() => {
      if (searchable) searchRef.current?.focus();
      else optionRefs.current[initialFocusIndex]?.focus();
    });
    return () => window.cancelAnimationFrame(focusFrame);
  }, [open, menuPosition, initialFocusIndex, searchable]);

  useEffect(() => {
    if (!open) setSearchTerm("");
  }, [open]);

  const showMenu = () => {
    focusPending.current = true;
    setSearchTerm("");
    setMenuPosition(null);
    if (preferBelow) triggerRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    window.requestAnimationFrame(() => setOpen(true));
    if (!searchable && initialFocusIndex !== undefined) optionRefs.current[initialFocusIndex]?.focus();
  };
  const chooseOption = (option) => {
    if (option.disabled) return;
    onChange({ target: { value: option.value } });
    setOpen(false);
    triggerRef.current?.focus();
  };
  const handleKeyDown = (event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.target === triggerRef.current) {
      event.preventDefault();
      showMenu();
      return;
    }
    if (searchable && event.target === searchRef.current
      && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      if (!enabledIndices.length) return;
      event.preventDefault();
      const optionIndex = event.key === "ArrowUp" || event.key === "End"
        ? enabledIndices[enabledIndices.length - 1]
        : enabledIndices[0];
      optionRefs.current[optionIndex]?.focus();
      return;
    }
    if (!open || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (!enabledIndices.length) return;
    event.preventDefault();
    const currentPosition = enabledIndices.indexOf(Number(event.target.dataset.optionIndex));
    const nextPosition = event.key === "Home" ? 0
      : event.key === "End" ? enabledIndices.length - 1
        : (currentPosition + (event.key === "ArrowDown" ? 1 : -1) + enabledIndices.length) % enabledIndices.length;
    const nextIndex = enabledIndices[nextPosition];
    if (nextIndex !== undefined) optionRefs.current[nextIndex]?.focus();
  };

  return <div ref={rootRef} className={`custom-select ${wrapperClassName}`} onKeyDown={handleKeyDown}>
    <button ref={triggerRef} type="button" className={`custom-select-trigger ${isField ? "field" : ""}`} onClick={() => open ? setOpen(false) : showMenu()} aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={listboxId} aria-required={required} disabled={disabled}>
      <span className={!selected || selected.disabled ? "custom-select-placeholder" : ""}>{selected?.label || placeholder}</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    <select className="custom-select-validation" value={value} required={required} disabled={disabled} tabIndex={-1} aria-hidden="true" onChange={() => {}} onInvalid={(event) => { event.preventDefault(); showMenu(); triggerRef.current?.focus(); }}>
      {normalizedOptions.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select>
    {open && menuPosition && createPortal(<div ref={menuRef} className={`custom-select-menu ${searchable ? "searchable-select-menu" : ""} ${menuClassName}`} onKeyDown={handleKeyDown} style={{ top: menuPosition.top, left: menuPosition.left, width: menuPosition.width, maxHeight: menuPosition.maxHeight }}>
      {searchable && <div className="custom-select-search"><Search size={15} aria-hidden="true" /><input ref={searchRef} type="search" role="searchbox" aria-label="Cari nama siswa" aria-autocomplete="list" placeholder="Cari nama siswa..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} /></div>}
      <div id={listboxId} className="custom-select-options" role="listbox" aria-label={ariaLabel || placeholder}>
        {visibleOptions.map((option, index) => <button key={option.value} ref={(element) => { optionRefs.current[index] = element; }} type="button" role="option" aria-selected={value === option.value} data-option-index={index} className={`custom-select-option ${value === option.value ? "selected" : ""}`} disabled={option.disabled} onClick={() => chooseOption(option)}>{option.label}{value === option.value && <Check size={14} />}</button>)}
        {!visibleOptions.length && <div className="custom-select-empty">Nama siswa tidak ditemukan.</div>}
      </div>
    </div>, document.body)}
  </div>;
}

function DatePicker({ value, onChange, required = false, disabled = false, ariaLabel = "Pilih tanggal" }) {
  const menuId = useId();
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState(null);
  const selectedDate = isValidIsoDate(value)
    ? new Date(`${value}T00:00:00`)
    : null;
  const initialDate = selectedDate || new Date();
  const [view, setView] = useState({ year: initialDate.getFullYear(), month: initialDate.getMonth() });
  const maxYear = Math.max(new Date().getFullYear() + 5, view.year);
  const days = getCalendarDays(view.year, view.month);
  const today = new Date();
  const selected = selectedDate ? value : "";
  const monthOptions = MONTH_NAMES.map((month, index) => ({ value: String(index), label: month }));
  const yearOptions = Array.from({ length: maxYear - 1899 }, (_, index) => String(1900 + index));
  const setViewFromDate = (date) => setView({ year: date.getFullYear(), month: date.getMonth() });
  const showPicker = () => {
    setViewFromDate(selectedDate || new Date());
    setMenuPosition(null);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const updatePosition = () => {
      const bounds = triggerRef.current?.getBoundingClientRect();
      if (!bounds) return;
      const availableBelow = window.innerHeight - bounds.bottom - 12;
      const availableAbove = bounds.top - 12;
      const openAbove = availableBelow < 360 && availableAbove > availableBelow;
      const maxHeight = Math.max(220, Math.min(420, openAbove ? availableAbove : availableBelow));
      const width = Math.min(320, window.innerWidth - 24);
      setMenuPosition({
        top: openAbove ? Math.max(12, bounds.top - maxHeight - 6) : bounds.bottom + 6,
        left: Math.max(12, Math.min(bounds.left, window.innerWidth - width - 12)),
        width,
        maxHeight,
      });
    };
    const closeOutside = (event) => {
      if (event.target.closest?.(".date-picker-options-menu")) return;
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      if (event.target.closest?.(".date-picker-options-menu")) return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    updatePosition();
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape, true);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape, true);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  const shiftMonth = (amount) => {
    const next = new Date(view.year, view.month + amount, 1);
    setViewFromDate(next);
  };
  const selectDay = (day) => {
    const isoDate = `${view.year}-${String(view.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    onChange({ target: { value: isoDate } });
    setOpen(false);
    triggerRef.current?.focus();
  };

  return <div ref={rootRef} className="date-picker">
    <button ref={triggerRef} type="button" className="field date-picker-trigger" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} aria-controls={menuId} aria-required={required} disabled={disabled} onClick={() => open ? setOpen(false) : showPicker()}>
      <span>{value ? formatDateId(value) : "Pilih tanggal"}</span><CalendarDays size={16} aria-hidden="true" />
    </button>
    <input className="custom-select-validation" type="text" value={value} onChange={() => {}} pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}" required={required} tabIndex={-1} aria-hidden="true" onInvalid={(event) => { event.preventDefault(); showPicker(); triggerRef.current?.focus(); }} />
    {open && menuPosition && createPortal(<div ref={menuRef} id={menuId} className="date-picker-menu" role="dialog" aria-label={ariaLabel} style={{ top: menuPosition.top, left: menuPosition.left, width: menuPosition.width, maxHeight: menuPosition.maxHeight }}>
      <div className="date-picker-heading">
        <b>{MONTH_NAMES[view.month]} {view.year}</b>
        <div><button type="button" className="date-nav-button" aria-label="Bulan sebelumnya" onClick={() => shiftMonth(-1)}><ChevronLeft size={16} /></button><button type="button" className="date-nav-button" aria-label="Bulan berikutnya" onClick={() => shiftMonth(1)}><ChevronRight size={16} /></button></div>
      </div>
      <div className="date-selector-grid">
        <div><span>Bulan</span><CustomSelect className="date-navigation-select" menuClassName="date-picker-options-menu" value={String(view.month)} onChange={(event) => setView((current) => ({ ...current, month: Number(event.target.value) }))} ariaLabel="Pilih bulan" options={monthOptions} /></div>
        <div><span>Tahun</span><CustomSelect className="date-navigation-select" menuClassName="date-picker-options-menu" value={String(view.year)} onChange={(event) => setView((current) => ({ ...current, year: Number(event.target.value) }))} ariaLabel="Pilih tahun" options={yearOptions} /></div>
      </div>
      <div className="date-calendar-grid">
        {WEEKDAY_NAMES.map((weekday) => <span className="date-weekday" key={weekday}>{weekday}</span>)}
        {days.map((day, index) => {
          if (!day) return <span className="date-empty" key={`empty-${index}`} />;
          const isoDate = `${view.year}-${String(view.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const isToday = today.getFullYear() === view.year && today.getMonth() === view.month && today.getDate() === day;
          return <button type="button" key={day} className={`date-day ${selected === isoDate ? "selected" : ""} ${isToday ? "today" : ""}`} aria-pressed={selected === isoDate} onClick={() => selectDay(day)}>{day}</button>;
        })}
      </div>
    </div>, document.body)}
  </div>;
}

function LoadingSkeleton({ label }) {
  return <main className="loading-shell" aria-busy="true" aria-label={label}>
    <header className="loading-topbar"><i className="skeleton-block skeleton-brand" /><i className="skeleton-block skeleton-control" /><i className="skeleton-block skeleton-avatar" /></header>
    <div className="loading-content">
      <i className="skeleton-block skeleton-hero" />
      <div className="loading-kpis">{Array.from({ length: 4 }, (_, index) => <i className="skeleton-block skeleton-kpi" key={index} />)}</div>
      <div className="loading-panels">{Array.from({ length: 3 }, (_, index) => <i className="skeleton-block skeleton-panel" key={index} />)}</div>
      <div className="loading-panels loading-panels-bottom">{Array.from({ length: 2 }, (_, index) => <i className="skeleton-block skeleton-panel" key={index} />)}</div>
    </div>
    <p className="loading-label" role="status">{label}</p>
  </main>;
}

function ConfirmModal({ title, text, onCancel, onConfirm, busy, confirmLabel = "Hapus", confirmClass = "button-danger" }) {
  return <Modal title={title} onClose={onCancel}>
    <div className="modal-body"><p className="muted">{text}</p></div>
    <footer className="modal-foot"><button className="button button-quiet" onClick={onCancel}>Batal</button><button className={`button ${confirmClass}`} disabled={busy} onClick={onConfirm}>{busy ? "Memproses..." : confirmLabel}</button></footer>
  </Modal>;
}

function Login({ onLogin, busy, error }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  return <main className="login-page">
    <section className="login-art">
      <div className="brand-lockup"><div className="brand-mark"><GraduationCap size={24} /></div><div><b>Buku Induk</b><span>Digital Sekolah</span></div></div>
      <div className="art-copy"><h1>Semua data siswa,<br /><em>dalam satu tempat.</em></h1><p>Kelola identitas, nilai semester, dan dokumentasi siswa dengan mudah dan aman.</p></div>
      <div className="art-shape shape-one" /><div className="art-shape shape-two" />
    </section>
    <section className="login-side"><div className="login-card">
      <div className="mobile-brand"><div className="brand-mark"><GraduationCap size={23} /></div><b>Buku Induk Digital</b></div>
      <h2>Masuk ke akun Anda</h2>
      <form onSubmit={(event) => { event.preventDefault(); onLogin(email, password); }}>
        <label className="field-label">Email</label><input className="field" type="email" placeholder="nama@sekolah.sch.id" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
        <label className="field-label">Kata sandi</label><div className="password-field"><input className="field" type={showPassword ? "text" : "password"} placeholder="Masukkan kata sandi" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button className="password-toggle" type="button" aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
        {error && <div className="form-error">{error}</div>}
        <button className="button button-primary login-submit" disabled={busy}>{busy ? "Memeriksa akun..." : "Masuk"} <ArrowRight size={17} /></button>
      </form>
    </div></section>
  </main>;
}

function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [dataErrors, setDataErrors] = useState({});
  const [dataReady, setDataReady] = useState(false);
  const [dataSyncAttempt, setDataSyncAttempt] = useState(0);
  const [data, setData] = useState(emptyData);
  const [classRecords, setClassRecords] = useState([]);
  const [academicYears, setAcademicYears] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [subjectsLoading, setSubjectsLoading] = useState(false);
  const [subjectLoadError, setSubjectLoadError] = useState("");
  const [subjectSyncAttempt, setSubjectSyncAttempt] = useState(0);
  const [homeroomUsers, setHomeroomUsers] = useState([]);
  const [schoolIdentity, setSchoolIdentity] = useState(getCachedSchoolIdentity);
  const [schoolIdentityLoading, setSchoolIdentityLoading] = useState(false);
  const [schoolIdentityLoadError, setSchoolIdentityLoadError] = useState("");
  const [schoolIdentitySyncAttempt, setSchoolIdentitySyncAttempt] = useState(0);
  const [configuredActiveYear, setConfiguredActiveYear] = useState(DEFAULT_ACADEMIC_YEAR);
  const [year, setYear] = useState(DEFAULT_ACADEMIC_YEAR);
  const [page, setPage] = useState(() => parseAppRoute(window.location.pathname));
  const tab = page.tab;
  const settingsTab = page.settingsTab;
  const [selectedId, setSelectedId] = useState("");
  const [sidebarMinimized, setSidebarMinimized] = useState(false);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const toastTimer = useRef(null);

  const setTab = useCallback((nextTab, nextSettingsTab = "identity") => {
    const nextPage = parseAppRoute(routeForPage(nextTab, nextSettingsTab));
    if (window.location.pathname !== nextPage.canonicalPath) {
      window.history.pushState(null, "", nextPage.canonicalPath);
    }
    setPage(nextPage);
  }, []);

  const setSettingsTab = useCallback((nextSettingsTab) => {
    setTab("pengaturan", nextSettingsTab);
  }, [setTab]);

  useEffect(() => {
    const syncRoute = () => setPage(parseAppRoute(window.location.pathname));
    const initialPage = parseAppRoute(window.location.pathname);
    if (window.location.pathname !== initialPage.canonicalPath) {
      window.history.replaceState(null, "", initialPage.canonicalPath);
    }
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);

  useEffect(() => {
    const startRipple = (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest("button:not(:disabled):not(.sidebar-scrim)");
      if (!button) return;
      const bounds = button.getBoundingClientRect();
      button.style.setProperty("--ripple-x", `${event.clientX - bounds.left}px`);
      button.style.setProperty("--ripple-y", `${event.clientY - bounds.top}px`);
      button.classList.remove("ripple-active");
      void button.offsetWidth;
      button.classList.add("ripple-active");
    };
    const finishRipple = (event) => {
      if (event.animationName === "button-ripple" && event.target instanceof Element) {
        event.target.classList.remove("ripple-active");
      }
    };
    document.addEventListener("pointerdown", startRipple, true);
    document.addEventListener("animationend", finishRipple, true);
    return () => {
      document.removeEventListener("pointerdown", startRipple, true);
      document.removeEventListener("animationend", finishRipple, true);
    };
  }, []);

  const isAdmin = profile?.role === "Admin";
  const isDemoMode = dataReady && Object.keys(dataErrors).length === 0 && isOperationalDataEmpty(data);
  const displayData = isDemoMode ? demoData : data;
  const availableYears = getAvailableYears(
    [...displayData.nilai, ...displayData.foto, ...displayData.penempatan_siswa, ...academicYears.map((item) => ({ tahunPelajaran: item.tahun }))],
    [configuredActiveYear],
  ).filter(isValidAcademicYear);
  const activeYear = getAvailableYears(
    [...displayData.nilai, ...displayData.foto, ...academicYears
      .filter((item) => item.rolloverCompleted !== false)
      .map((item) => ({ tahunPelajaran: item.tahun }))],
    [configuredActiveYear],
  ).filter(isValidAcademicYear)[0] || configuredActiveYear;
  const classes = getClassesForYear(classRecords, activeYear);
  const activeStudents = displayData.siswa.filter(isActiveStudent);
  const transferredStudents = displayData.siswa.filter((student) => student.statusSiswa === "Pindah");
  const exitedStudents = displayData.siswa.filter((student) => student.statusSiswa === "Keluar");
  const activeDisplayData = { ...displayData, siswa: activeStudents };
  const subjectRecords = useMemo(() => subjects
    .map((subject) => ({ ...subject, nama: String(subject.nama || "").trim() }))
    .filter((subject) => subject.id && subject.nama), [subjects]);
  const subjectNames = useMemo(() => [...new Set([
    ...subjectRecords.map((subject) => subject.nama),
    ...displayData.nilai.map((record) => String(record.mata_pelajaran || "").trim()),
  ].filter(Boolean))], [subjectRecords, displayData.nilai]);
  const activeStudent = activeStudents.find((student) => student.id === selectedId) || activeStudents[0] || null;
  const yearGrades = filterByYear(displayData.nilai, year);
  const yearPhotos = filterByYear(displayData.foto, year);
  const yearSubjectNames = [...new Set([
    ...subjectRecords.map((subject) => subject.nama),
    ...yearGrades.map((record) => String(record.mata_pelajaran || "").trim()),
  ].filter(Boolean))];
  const yearAttendance = filterAttendanceByYear(displayData.absensi, year, academicYears);
  const yearEvents = displayData.riwayat_siswa
    .filter((event) => event.tahunPelajaran === year)
    .map((event) => ({ studentId: event.studentId, kelas: event.kelas }));
  const yearAlumni = displayData.alumni
    .filter((record) => record.tahunLulus === year && record.sourceStudentId)
    .map((record) => ({
      studentId: record.sourceStudentId,
      kelas: record.kelasTerakhir || record.kelas || "",
    }));
  const yearEvidence = [...yearGrades, ...yearPhotos, ...yearAttendance, ...yearEvents, ...yearAlumni];
  const yearStudents = getStudentsForAcademicYear(
    displayData.siswa, displayData.penempatan_siswa, year, activeYear, yearEvidence,
  );
  const yearClasses = getClassesForYear(classRecords, year);
  const getStudentGradeLevel = (student) => {
    const className = String(student?.kelas || "").trim();
    const classRecord = yearClasses.find((item) => String(item.nama || "").trim() === className && item.tahunPelajaran === year)
      || yearClasses.find((item) => String(item.nama || "").trim() === className);
    return String(classRecord?.tingkat || "").trim();
  };
  const subjectsForStudent = (student) => getSubjectsForClassLevel(subjectRecords, getStudentGradeLevel(student));
  const reportStudents = yearStudents;
  const loadError = Object.entries(dataErrors).map(([name, error]) => `${name}: ${error}`).join(" · ");
  const toastMessage = (message) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 4000);
  };
  const toastSuccess = (message, activity) => {
    toastMessage(message);
    if (!activity) return;
    adminRequest("record-activity", activity).catch((error) => {
      console.error("Activity log save failed", {
        activityType: activity.activityType,
        resourceType: activity.resourceType,
        message: error?.message || String(error),
      });
      toastMessage(`${message} Log aktivitas gagal disimpan: ${getError(error)}`);
    });
  };
  const assertDataSynced = () => {
    if (Object.keys(dataErrors).length) throw new Error("Perubahan diblokir karena sebagian data Firestore belum tersinkron. Perbaiki koneksi lalu coba lagi.");
  };
  useEffect(() => {
    if (!user || !dataReady || Object.keys(dataErrors).length || isDemoMode || activeYear === configuredActiveYear) return;
    const batch = writeBatch(db);
    batch.set(doc(db, "konfigurasi", "tahunPelajaran"), {
      tahunAktif: activeYear,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    }, { merge: true });
    batch.commit().catch((error) => {
      console.error("Tahun pelajaran terbaru gagal dijadikan aktif.", error);
      toastMessage(`Pembaruan tahun pelajaran aktif gagal: ${getError(error)}`);
    });
  }, [user?.uid, dataReady, dataErrors, isDemoMode, activeYear, configuredActiveYear]);
  useEffect(() => {
    if (year === configuredActiveYear && activeYear !== configuredActiveYear) setYear(activeYear);
  }, [year, configuredActiveYear, activeYear]);
  const preventDemoMutation = () => {
    if (!isDemoMode) return false;
    toastMessage("Contoh hanya untuk pratinjau. Gunakan Tambah Siswa, Tambah Alumni, atau Impor Excel untuk mulai mengisi data nyata.");
    return true;
  };

  useEffect(() => () => clearPhotoUrlCache(), [user?.uid]);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  useEffect(() => {
    if (!isFirebaseConfigured) { setAuthReady(true); return undefined; }
    let active = true;
    let profileUnsubscribe;
    const authUnsubscribe = onAuthStateChanged(auth, (currentUser) => {
      if (profileUnsubscribe) profileUnsubscribe();
      profileUnsubscribe = null;
      setUser(currentUser);
      setProfile(null);
      setAuthReady(false);
      if (!currentUser) {
        setAuthReady(true);
        return;
      }
      const uid = currentUser.uid;
      profileUnsubscribe = onSnapshot(doc(db, "users", uid), (profileSnapshot) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        if (!profileSnapshot.exists()) {
          setLoginError("Profil belum disiapkan. Minta administrator menambahkan dokumen users untuk akun Anda.");
          setProfile(null);
          setAuthReady(true);
          signOut(auth).catch((error) => setLoginError(getError(error)));
          return;
        }
        const userProfile = profileSnapshot.data();
        if (userProfile.aktif !== true || !["Admin", "Guru"].includes(userProfile.role)) {
          setLoginError("Akun tidak aktif atau tidak memiliki peran staf yang diizinkan.");
          setProfile(null);
          setAuthReady(true);
          signOut(auth).catch((error) => setLoginError(getError(error)));
          return;
        }
        setProfile({ ...userProfile, uid, email: currentUser.email });
        setLoginError("");
        setAuthReady(true);
      }, (error) => {
        if (!active || auth.currentUser?.uid !== uid) return;
        setLoginError(`Profil akun tidak dapat dimuat: ${getError(error)}`);
        setProfile(null);
        setAuthReady(true);
        signOut(auth).catch((signOutError) => setLoginError(getError(signOutError)));
      });
    });
    return () => {
      active = false;
      authUnsubscribe();
      if (profileUnsubscribe) profileUnsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user || !profile) {
      setData(emptyData);
      setClassRecords([]);
      setAcademicYears([]);
      setSubjects([]);
      setSubjectsLoading(false);
      setSubjectLoadError("");
      setSchoolIdentity(DEFAULT_SCHOOL_IDENTITY);
      setSchoolIdentityLoading(false);
      setSchoolIdentityLoadError("");
      setConfiguredActiveYear(DEFAULT_ACADEMIC_YEAR);
      setYear(DEFAULT_ACADEMIC_YEAR);
      setDataErrors({});
      setDataReady(false);
      return undefined;
    }
    let active = true;
    const pending = new Set([...DATA_COLLECTIONS, ...MANAGEMENT_SNAPSHOTS]);
    const unsubscribes = [];
    setData(emptyData);
    setClassRecords([]);
    setAcademicYears([]);
    setConfiguredActiveYear(DEFAULT_ACADEMIC_YEAR);
    setYear(DEFAULT_ACADEMIC_YEAR);
    setDataErrors({});
    setDataReady(false);
    const markInitialSnapshot = (name) => {
      pending.delete(name);
      if (!pending.size) setDataReady(true);
    };
    const assignedClassNames = [...new Set((
      Array.isArray(profile.kelasIds)
        ? profile.kelasIds
        : typeof profile.kelas === "string" ? [profile.kelas] : []
    ).map((name) => String(name || "").trim()).filter(Boolean))];
    const collectionQueries = (name) => {
      if (profile.role === "Admin") return [collection(db, name)];
      const field = { siswa: "kelas", nilai: "kelas", foto: "kelas", absensi: "kelas", alumni: "kelasTerakhir", penempatan_siswa: "kelas", riwayat_siswa: "kelas" }[name];
      if (!field || !assignedClassNames.length) return [];
      return Array.from({ length: Math.ceil(assignedClassNames.length / 30) }, (_, index) =>
        query(collection(db, name), where(field, "in", assignedClassNames.slice(index * 30, (index + 1) * 30))));
    };
    if (profile.role === "Guru" && !assignedClassNames.length) {
      setDataErrors({ penugasan: "Akun Guru belum ditugaskan ke kelas. Minta Admin mengatur kelas pada Manajemen Pengguna." });
    }
    DATA_COLLECTIONS.forEach((name) => {
      const sources = collectionQueries(name);
      if (!sources.length) {
        setData((previous) => ({ ...previous, [name]: [] }));
        markInitialSnapshot(name);
        return;
      }
      const queryResults = new Map();
      const initialQueries = new Set();
      const queryErrors = new Map();
      const updateQueryState = (index, message = "") => {
        if (!initialQueries.has(index)) {
          initialQueries.add(index);
          if (initialQueries.size === sources.length) markInitialSnapshot(name);
        }
        if (message) queryErrors.set(index, message);
        else queryErrors.delete(index);
        setDataErrors((previous) => {
          const next = { ...previous };
          const errorMessage = [...queryErrors.values()][0];
          if (errorMessage) next[name] = errorMessage;
          else delete next[name];
          return next;
        });
      };
      const subscriptions = sources.map((source, index) => onSnapshot(source, (snapshot) => {
        if (!active) return;
        queryResults.set(index, snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
        const merged = new Map();
        queryResults.forEach((records) => records.forEach((record) => merged.set(record.id, record)));
        setData((previous) => ({ ...previous, [name]: [...merged.values()] }));
        updateQueryState(index);
      }, (error) => {
        if (!active) return;
        updateQueryState(index, getError(error));
      }));
      unsubscribes.push(...subscriptions);
    });
    const subscribeManagementCollection = (name, setter) => {
      const source = name === "kelas" && profile.role !== "Admin"
        ? assignedClassNames.length
          ? query(collection(db, name), where("nama", "in", assignedClassNames.slice(0, 30)))
          : null
        : collection(db, name);
      if (!source) {
        setter([]);
        markInitialSnapshot(name);
        return;
      }
      const unsubscribe = onSnapshot(source, (snapshot) => {
        if (!active) return;
        setter(snapshot.docs.map((item) => ({ ...item.data(), id: item.id })));
        setDataErrors((previous) => {
          const next = { ...previous };
          delete next[name];
          return next;
        });
        markInitialSnapshot(name);
      }, (error) => {
        if (!active) return;
        setDataErrors((previous) => ({ ...previous, [name]: getError(error) }));
        markInitialSnapshot(name);
      });
      unsubscribes.push(unsubscribe);
    };
    subscribeManagementCollection("kelas", setClassRecords);
    subscribeManagementCollection("tahun_pelajaran", setAcademicYears);
    const activeYearUnsubscribe = onSnapshot(doc(db, "konfigurasi", "tahunPelajaran"), (snapshot) => {
      if (!active) return;
      const configuredYear = snapshot.exists() ? snapshot.data().tahunAktif : DEFAULT_ACADEMIC_YEAR;
      if (!isValidAcademicYear(configuredYear)) {
        setDataErrors((previous) => ({ ...previous, tahunAktif: "Konfigurasi tahun pelajaran aktif tidak valid." }));
        markInitialSnapshot("tahunAktif");
        return;
      }
      setConfiguredActiveYear(configuredYear);
      setYear(configuredYear);
      setDataErrors((previous) => {
        const next = { ...previous };
        delete next.tahunAktif;
        return next;
      });
      markInitialSnapshot("tahunAktif");
    }, (error) => {
      if (!active) return;
      setDataErrors((previous) => ({ ...previous, tahunAktif: getError(error) }));
      markInitialSnapshot("tahunAktif");
    });
    unsubscribes.push(activeYearUnsubscribe);
    return () => {
      active = false;
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [user?.uid, profile?.uid, profile?.role, profile?.aktif, dataSyncAttempt]);

  useEffect(() => {
    if (!user || !profile) {
      setSchoolIdentity(getCachedSchoolIdentity());
      setSchoolIdentityLoading(false);
      setSchoolIdentityLoadError("");
      return undefined;
    }
    let active = true;
    setSchoolIdentity(getCachedSchoolIdentity());
    setSchoolIdentityLoading(true);
    setSchoolIdentityLoadError("");
    adminRequest("get-school-identity").then((result) => {
      if (active) {
        const identity = { ...DEFAULT_SCHOOL_IDENTITY, ...(result.identity || {}) };
        setSchoolIdentity(identity);
        cacheSchoolName(identity.namaSekolah);
      }
    }).catch((error) => {
      if (active) setSchoolIdentityLoadError(getError(error));
    }).finally(() => {
      if (active) setSchoolIdentityLoading(false);
    });
    return () => { active = false; };
  }, [user?.uid, profile?.uid, profile?.role, profile?.aktif, schoolIdentitySyncAttempt]);

  useEffect(() => {
    if (!user || !profile) {
      setSubjects([]);
      setSubjectsLoading(false);
      setSubjectLoadError("");
      return undefined;
    }
    let active = true;
    setSubjects([]);
    setSubjectsLoading(true);
    setSubjectLoadError("");
    adminRequest("list-subjects").then((result) => {
      if (active) setSubjects(Array.isArray(result.subjects) ? result.subjects : []);
    }).catch((error) => {
      if (active) setSubjectLoadError(getError(error));
    }).finally(() => {
      if (active) setSubjectsLoading(false);
    });
    return () => { active = false; };
  }, [user?.uid, profile?.uid, profile?.role, profile?.aktif, subjectSyncAttempt]);

  useEffect(() => {
    const favicon = document.getElementById("school-favicon");
    if (!favicon) return;
    favicon.href = schoolIdentity.logoData || "/assets/school-crest.svg";
    favicon.type = schoolIdentity.logoData?.match(/^data:(image\/[^;]+)/)?.[1] || "image/svg+xml";
  }, [schoolIdentity.logoData]);

  useEffect(() => {
    const schoolName = schoolIdentity.namaSekolah?.trim() || SCHOOL;
    document.title = `Buku Induk Digital · ${schoolName}`;
  }, [schoolIdentity.namaSekolah]);

  const handleLogin = async (email, password) => {
    setLoginBusy(true); setLoginError("");
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      toastSuccess("Berhasil masuk.", { activityType: "login", resourceType: "account" });
    }
    catch (error) { setLoginError(error.code === "auth/invalid-credential" ? "Email atau kata sandi tidak sesuai." : getError(error)); }
    finally { setLoginBusy(false); }
  };
  const checkStudentImportDuplicates = async (students) => {
    const normalizedNis = students.map((student) => student.nis.trim().toLocaleLowerCase());
    if (new Set(normalizedNis).size !== normalizedNis.length) throw new Error("File Excel memiliki NIS duplikat.");
    for (let start = 0; start < students.length; start += 30) {
      const chunk = students.slice(start, start + 30);
      const result = await adminRequest("check-student-nis", { nisList: chunk.map((student) => student.nis) });
      if (result.duplicates?.length) throw new Error("Sebagian NIS pada file Excel sudah digunakan siswa atau alumni.");
    }
  };
  const previewStudentImport = async (file) => {
    setBusy(true);
    try {
      assertDataSynced();
      if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > 5 * 1024 * 1024) {
        throw new Error("Pilih file .xlsx berukuran maksimal 5 MB.");
      }
      const { parseStudentExcel } = await import("./excel.js");
      const students = await parseStudentExcel(await file.arrayBuffer());
      await checkStudentImportDuplicates(students);
      return students;
    } finally { setBusy(false); }
  };
  const importStudents = async (students) => {
    setBusy(true);
    let imported = 0;
    try {
      assertDataSynced();
      const reconciled = reconcileImportedStudentClasses(students, classes);
      if (reconciled.missingClasses.length) {
        throw new Error(`Tambahkan kelas berikut pada Data Kelas sebelum menyimpan: ${reconciled.missingClasses.join(", ")}.`);
      }
      const profileError = reconciled.students.map(getStudentProfileValidationError).find(Boolean);
      if (profileError) throw new Error(profileError);
      await checkStudentImportDuplicates(reconciled.students);
      for (let start = 0; start < reconciled.students.length; start += 200) {
        const batch = writeBatch(db);
        const createdStudents = reconciled.students.slice(start, start + 200).map((student) => {
          const studentRef = doc(collection(db, "siswa"));
          batch.set(studentRef, {
            ...student,
            status_data: isStudentComplete(student) ? "Lengkap" : "Belum Lengkap",
            createdAt: serverTimestamp(),
            createdBy: user.uid,
          });
          return { student, studentRef };
        });
        await batch.commit();
        imported += createdStudents.length;
        for (let placementStart = 0; placementStart < createdStudents.length; placementStart += 8) {
          const placementBatch = writeBatch(db);
          createdStudents.slice(placementStart, placementStart + 8).forEach(({ student, studentRef }) => {
            placementBatch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, studentRef.id)), {
              studentId: studentRef.id,
              tahunPelajaran: activeYear,
              kelas: student.kelas,
              status: "Aktif",
              createdAt: serverTimestamp(),
              createdBy: user.uid,
            });
          });
          await placementBatch.commit();
        }
      }
      toastSuccess(`${imported} siswa berhasil diimpor.`, { activityType: "import", resourceType: "student", count: imported });
      return true;
    } catch (error) {
      if (imported) {
        toastSuccess(`${imported} siswa sudah tersimpan; impor berhenti: ${getError(error)}`, {
          activityType: "import", resourceType: "student", count: imported,
        });
      } else toastMessage(getError(error));
      return imported > 0;
    } finally { setBusy(false); }
  };
  const saveSubject = async (values, subjectId = "") => {
    setBusy(true);
    try {
      const { subject } = await adminRequest("save-subject", {
        subjectId,
        nama: values.nama,
        kode: values.kode,
        jenjangKelas: values.jenjangKelas,
        kategori: values.kategori,
        namaGuru: values.namaGuru,
      });
      setSubjects((previous) => [...previous.filter((item) => item.id !== subject.id), subject]
        .sort((left, right) => left.nama.localeCompare(right.nama, "id")));
      setSubjectLoadError("");
      toastSuccess(subjectId ? "Mata pelajaran berhasil diperbarui." : "Mata pelajaran berhasil ditambahkan.", {
        activityType: subjectId ? "update" : "create",
        resourceType: "subject",
      });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const deleteSubject = async (subjectId) => {
    setBusy(true);
    try {
      await adminRequest("delete-subject", { subjectId });
      setSubjects((previous) => previous.filter((item) => item.id !== subjectId));
      toastSuccess("Mata pelajaran berhasil dihapus. Nilai lama tetap tersimpan sebagai riwayat.", {
        activityType: "delete", resourceType: "subject",
      });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const saveClass = async (values, editRecord = null) => {
    setBusy(true);
    let saveStage = "pemeriksaan data kelas";
    try {
      if (!isAdmin) throw new Error("Hanya administrator yang dapat mengubah data kelas.");
      assertDataSynced();
      const normalized = {
        nama: String(values.nama || "").trim(),
        tingkat: String(values.tingkat || "").trim(),
        waliKelas: String(values.waliKelas || "").trim(),
      };
      if (!normalized.nama || !normalized.tingkat || !normalized.waliKelas) {
        throw new Error("Nama kelas, tingkat kelas, dan wali kelas wajib diisi.");
      }
      if (!getClassGradeLevels(schoolIdentity.jenjangPendidikan).includes(normalized.tingkat)) {
        throw new Error("Tingkat kelas tidak sesuai dengan jenjang pendidikan sekolah.");
      }
      const namaNormalisasi = normalized.nama.toLocaleLowerCase();
      if (classes.some((item) => item.id !== editRecord?.id && String(item.nama || "").trim().toLocaleLowerCase() === namaNormalisasi)) {
        throw new Error("Nama kelas tersebut sudah terdaftar.");
      }
      saveStage = "pemeriksaan duplikasi data kelas";
      const duplicate = await getDocsFromServer(query(collection(db, "kelas"), where("namaNormalisasi", "==", namaNormalisasi)));
      if (duplicate.docs.some((item) => item.id !== editRecord?.id && (!item.data().tahunPelajaran || item.data().tahunPelajaran === activeYear))) {
        throw new Error("Nama kelas tersebut sudah terdaftar pada tahun pelajaran aktif.");
      }
      if (editRecord) {
        saveStage = "pembaruan data kelas dan siswa terkait";
        const studentsToRename = activeStudents.filter((student) =>
          String(student.kelas || "").trim().toLocaleLowerCase() === String(editRecord.nama || "").trim().toLocaleLowerCase());
        await adminRequest("save-class", { id: editRecord.id, year: activeYear, values: normalized });
        toastSuccess("Data kelas berhasil diperbarui.", {
          activityType: "update", resourceType: "class", count: Math.max(studentsToRename.length, 1),
        });
      } else {
        saveStage = "penyimpanan data kelas";
        await adminRequest("save-class", { year: activeYear, values: normalized });
        toastSuccess("Data kelas berhasil ditambahkan.", { activityType: "create", resourceType: "class" });
      }
      return true;
    } catch (error) {
      const errorMessage = getError(error);
      const isPermissionError = String(error?.code || "").includes("permission-denied")
        || errorMessage.toLowerCase().includes("missing or insufficient permissions");
      toastMessage(isPermissionError ? `${errorMessage} (tahap: ${saveStage})` : errorMessage);
      return false;
    } finally { setBusy(false); }
  };
  const deleteClass = async (classRecord) => {
    setBusy(true);
    try {
      if (!isAdmin) throw new Error("Hanya administrator yang dapat menghapus data kelas.");
      assertDataSynced();
      if (!classes.some((item) => item.id === classRecord.id)) {
        throw new Error("Data kelas tidak ditemukan pada tahun pelajaran aktif.");
      }
      const assignedCount = activeStudents.filter((student) =>
        String(student.kelas || "").trim().toLocaleLowerCase() === String(classRecord.nama || "").trim().toLocaleLowerCase()).length;
      if (assignedCount) {
        throw new Error(`Kelas ${classRecord.nama} masih digunakan oleh ${assignedCount} siswa aktif. Pindahkan siswa ke kelas lain sebelum menghapus.`);
      }
      await adminRequest("delete-class", { id: classRecord.id });
      toastSuccess("Data kelas berhasil dihapus.", { activityType: "delete", resourceType: "class" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const rolloverAcademicYear = async (tahun, options, yearValues = {}) => {
    assertDataSynced();
    if (!isNextAcademicYear(activeYear, tahun)) {
      throw new Error(`Kenaikan kelas hanya dapat dilakukan dari ${activeYear} ke tahun pelajaran berikutnya.`);
    }
    const rolloverOptions = {
      advanceStudents: Boolean(options?.advanceStudents),
      graduateFinal: Boolean(options?.graduateFinal),
    };
    const rolloverPlan = planStudentRollover(
      activeStudents.filter((student) => student.rolloverToYear !== tahun),
      classes,
      getClassGradeLevels(schoolIdentity.jenjangPendidikan),
      rolloverOptions,
    );
    const seenGraduateNis = new Set();
    rolloverPlan.graduates.forEach((student) => {
      const nis = String(student.nis || "").trim();
      if (seenGraduateNis.has(nis)) throw new Error(`NIS ${nis} tercatat lebih dari sekali pada siswa kelas akhir.`);
      seenGraduateNis.add(nis);
      const existing = data.alumni.find((item) => String(item.nis || "").trim() === nis);
      if (existing && existing.sourceStudentId !== student.id) {
        throw new Error(`NIS ${nis} sudah ada di Data Alumni. Periksa data sebelum melanjutkan.`);
      }
      if (existing && existing.tahunLulus !== activeYear) {
        throw new Error(`Data alumni ${student.nama} sudah tercatat pada tahun lulus yang berbeda.`);
      }
    });

    const yearRef = doc(db, "tahun_pelajaran", tahun.replace("/", "-"));
    const yearMetadata = {
      tahun: tahun,
      rolloverCompleted: false,
      rolloverOptions: {
        naikkanKelas: rolloverOptions.advanceStudents,
        luluskanKelasAkhir: rolloverOptions.graduateFinal,
      },
      rolloverUpdatedAt: serverTimestamp(),
      updatedBy: user.uid,
      ...(yearValues.tanggalMulai ? { tanggalMulai: yearValues.tanggalMulai } : {}),
      ...(yearValues.tanggalAkhir ? { tanggalAkhir: yearValues.tanggalAkhir } : {}),
    };
    const startBatch = writeBatch(db);
    startBatch.set(yearRef, {
      ...yearMetadata,
      ...(!academicYears.some((item) => item.tahun === tahun) ? { createdAt: serverTimestamp(), createdBy: user.uid } : {}),
    }, { merge: true });
    await startBatch.commit();

    for (let start = 0; start < classes.length; start += 200) {
      const batch = writeBatch(db);
      classes.slice(start, start + 200).forEach((item) => {
        if (!item.tahunPelajaran) {
          batch.update(doc(db, "kelas", item.id), {
            tahunPelajaran: activeYear,
            updatedAt: serverTimestamp(),
          });
        }
        const { id: sourceClassId, ...sourceClass } = item;
        batch.set(doc(db, "kelas", yearClassDocumentId(tahun, item.nama)), {
          ...sourceClass,
          tahunPelajaran: tahun,
          sourceClassId,
          clonedFromYear: activeYear,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        }, { merge: true });
      });
      await batch.commit();
    }

    const rolloverStudents = activeStudents.filter((student) => student.rolloverToYear !== tahun);
    const promotedClassByStudent = new Map(rolloverPlan.promoted.map(({ student, nextClassName }) => [student.id, nextClassName]));
    const graduatesByStudent = new Set(rolloverPlan.graduates.map((student) => student.id));
    for (let start = 0; start < rolloverStudents.length; start += 200) {
      const batch = writeBatch(db);
      rolloverStudents.slice(start, start + 200).forEach((student) => {
        const sourceEnrollment = {
          studentId: student.id,
          tahunPelajaran: activeYear,
          kelas: student.kelas,
          status: graduatesByStudent.has(student.id) ? "Lulus" : "Aktif",
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        };
        batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, student.id)), sourceEnrollment, { merge: true });
        if (!graduatesByStudent.has(student.id)) {
          batch.set(doc(db, "penempatan_siswa", placementDocumentId(tahun, student.id)), {
            ...sourceEnrollment,
            tahunPelajaran: tahun,
            kelas: promotedClassByStudent.get(student.id) || student.kelas,
            status: "Aktif",
            createdAt: serverTimestamp(),
            createdBy: user.uid,
          }, { merge: true });
        }
      });
      await batch.commit();
    }

    const studentChanges = [
      ...rolloverPlan.promoted.map(({ student, nextClassName }) => ({ type: "promote", student, nextClassName })),
      ...rolloverPlan.graduates.map((student) => ({ type: "graduate", student })),
    ];
    for (let start = 0; start < studentChanges.length; start += 150) {
      const batch = writeBatch(db);
      studentChanges.slice(start, start + 150).forEach((change) => {
        if (change.type === "promote") {
          batch.update(doc(db, "siswa", change.student.id), {
            kelas: change.nextClassName,
            rolloverToYear: tahun,
            updatedAt: serverTimestamp(),
          });
        } else {
          const { id: sourceStudentId, ...studentData } = change.student;
          batch.set(doc(db, "alumni", graduateDocumentId(activeYear, sourceStudentId)), {
            ...studentData,
            statusSiswa: "Lulus",
            sourceStudentId,
            kelasTerakhir: change.student.kelas || "",
            tahunLulus: activeYear,
            sumber: "kelulusan",
            graduatedAt: serverTimestamp(),
            graduatedBy: user.uid,
          }, { merge: true });
          batch.update(doc(db, "siswa", sourceStudentId), {
            statusSiswa: "Lulus",
            tahunLulus: activeYear,
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(doc(collection(db, "riwayat_siswa")), {
          studentId: change.student.id,
          studentNama: change.student.nama || "",
          tahunPelajaran: change.type === "promote" ? tahun : activeYear,
          kelas: change.type === "promote" ? change.nextClassName : change.student.kelas || "",
          jenis: change.type === "promote" ? "Naik Kelas" : "Lulus",
          ...(change.type === "promote" ? { detail: `Dari ${change.student.kelas} ke ${change.nextClassName}` } : {}),
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        });
      });
      await batch.commit();
    }

    const finishBatch = writeBatch(db);
    finishBatch.set(yearRef, {
      tahun,
      rolloverCompleted: true,
      rolloverCompletedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    }, { merge: true });
    finishBatch.set(doc(db, "konfigurasi", "tahunPelajaran"), {
      tahunAktif: tahun, updatedAt: serverTimestamp(), updatedBy: user.uid,
    }, { merge: true });
    await finishBatch.commit();
    setYear(tahun);
    return { promoted: rolloverPlan.promoted.length, graduates: rolloverPlan.graduates.length };
  };

  const addAcademicYear = async (values, options) => {
    setBusy(true);
    try {
      if (!isAdmin) throw new Error("Hanya Admin yang dapat menambah tahun pelajaran.");
      assertDataSynced();
      const { tahun, tanggalMulai, tanggalAkhir } = values;
      if (!isValidAcademicYear(tahun)) throw new Error("Format tahun pelajaran harus berurutan, misalnya 2026/2027.");
      if (!isValidAcademicYearRange(tanggalMulai, tanggalAkhir)) throw new Error("Tanggal mulai dan akhir tahun pelajaran tidak valid.");
      if (hasAcademicYearDateOverlap(tanggalMulai, tanggalAkhir, academicYears)) {
        throw new Error("Rentang tanggal bertumpang tindih dengan tahun pelajaran lain.");
      }
      const nextActiveYear = isNextAcademicYear(activeYear, tahun);
      if (Number(tahun.slice(0, 4)) > Number(activeYear.slice(0, 4)) && !nextActiveYear) {
        throw new Error(`Tahun baru harus berurutan setelah ${activeYear}.`);
      }
      const existingYear = academicYears.find((item) => item.tahun === tahun);
      const canResume = nextActiveYear && existingYear?.rolloverCompleted === false;
      if (existingYear && !canResume) throw new Error("Tahun pelajaran tersebut sudah terdaftar.");
      if (canResume && (existingYear.tanggalMulai !== tanggalMulai || existingYear.tanggalAkhir !== tanggalAkhir)) {
        throw new Error("Tanggal tahun pelajaran tidak sama dengan data rollover yang belum selesai.");
      }
      const duplicate = await getDocsFromServer(query(collection(db, "tahun_pelajaran"), where("tahun", "==", tahun)));
      if (!duplicate.empty && !canResume) throw new Error("Tahun pelajaran tersebut sudah terdaftar.");
      if (nextActiveYear) {
        const result = await rolloverAcademicYear(tahun, options, { tanggalMulai, tanggalAkhir });
        setModal(null);
        toastSuccess(`${tahun} aktif. ${result.promoted} siswa naik kelas dan ${result.graduates} siswa masuk Data Alumni.`, {
          activityType: "rollover",
          resourceType: "academic-year",
          count: result.promoted + result.graduates,
        });
      } else {
        const batch = writeBatch(db);
        batch.set(doc(db, "tahun_pelajaran", tahun.replace("/", "-")), {
          tahun, tanggalMulai, tanggalAkhir, rolloverCompleted: true,
          createdAt: serverTimestamp(), createdBy: user.uid,
        });
        await batch.commit();
        setModal(null);
        toastSuccess(`${tahun} berhasil ditambahkan sebagai tahun arsip.`, {
          activityType: "create", resourceType: "academic-year",
        });
      }
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const updateAcademicYear = async (record, values) => {
    setBusy(true);
    try {
      if (!isAdmin) throw new Error("Hanya Admin yang dapat mengubah tahun pelajaran.");
      assertDataSynced();
      if (!academicYears.some((item) => item.id === record.id)) throw new Error("Tahun pelajaran tidak ditemukan.");
      if (values.tahun !== record.tahun) throw new Error("Nama tahun pelajaran tidak dapat diubah karena menjadi kunci arsip nilai dan foto.");
      if (!isValidAcademicYearRange(values.tanggalMulai, values.tanggalAkhir)) {
        throw new Error("Tanggal mulai dan akhir tahun pelajaran tidak valid.");
      }
      if (hasAcademicYearDateOverlap(values.tanggalMulai, values.tanggalAkhir, academicYears, record.tahun)) {
        throw new Error("Rentang tanggal bertumpang tindih dengan tahun pelajaran lain.");
      }
      await updateDoc(doc(db, "tahun_pelajaran", record.id), {
        tanggalMulai: values.tanggalMulai,
        tanggalAkhir: values.tanggalAkhir,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      setModal(null);
      toastSuccess(`${record.tahun} berhasil diperbarui.`, { activityType: "update", resourceType: "academic-year" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const deleteAcademicYear = async (record) => {
    if (preventDemoMutation()) return;
    setBusy(true);
    try {
      assertDataSynced();
      if (!isAdmin) throw new Error("Hanya Admin yang dapat menghapus tahun pelajaran.");
      if (!record || !isValidAcademicYear(record.tahun)) throw new Error("Tahun pelajaran tidak valid.");
      if (record.tahun === activeYear) throw new Error("Tahun terbaru yang aktif tidak dapat dihapus.");
      if (record.rolloverCompleted === false) throw new Error("Rollover tahun ini belum selesai dan harus dilanjutkan sebelum dapat dihapus.");
      if (filterByYear(data.nilai, record.tahun).length || filterByYear(data.foto, record.tahun).length) {
        throw new Error("Tahun ini masih memiliki nilai atau foto. Hanya tahun yang kosong yang dapat dihapus.");
      }
      if (data.penempatan_siswa.some((item) => item.tahunPelajaran === record.tahun)
        || data.riwayat_siswa.some((item) => item.tahunPelajaran === record.tahun)
        || filterAttendanceByYear(data.absensi, record.tahun, academicYears).length) {
        throw new Error("Tahun ini masih memiliki riwayat penempatan atau absensi.");
      }
      const yearClasses = classRecords.filter((item) => item.tahunPelajaran === record.tahun);
      for (let start = 0; start < yearClasses.length; start += 450) {
        const batch = writeBatch(db);
        yearClasses.slice(start, start + 450).forEach((item) => batch.delete(doc(db, "kelas", item.id)));
        await batch.commit();
      }
      const batch = writeBatch(db);
      batch.delete(doc(db, "tahun_pelajaran", record.id));
      await batch.commit();
      if (year === record.tahun) setYear(activeYear);
      setModal(null);
      toastSuccess(`Tahun pelajaran ${record.tahun} yang kosong berhasil dihapus.`, {
        activityType: "delete", resourceType: "academic-year", count: yearClasses.length + 1,
      });
    } catch (error) {
      toastMessage(getError(error));
    } finally { setBusy(false); }
  };
  const logout = async () => {
    setLogoutBusy(true);
    let activityError = "";
    try {
      await adminRequest("record-activity", { activityType: "logout", resourceType: "account" });
    } catch (error) {
      activityError = getError(error);
      console.error("Activity log save failed", {
        activityType: "logout",
        resourceType: "account",
        message: error?.message || String(error),
      });
    }
    try {
      await signOut(auth);
      setLogoutConfirmOpen(false);
      setLoginError(activityError ? `Keluar berhasil, tetapi log aktivitas gagal disimpan: ${activityError}` : "");
    } catch (error) {
      toastMessage(getError(error));
    } finally {
      setLogoutBusy(false);
    }
  };
  const saveSchoolIdentity = async (values) => {
    setBusy(true);
    try {
      if (!isAdmin) throw new Error("Hanya Admin yang dapat mengubah identitas sekolah.");
      const normalized = {
        namaSekolah: String(values.namaSekolah || "").trim(),
        jenjangPendidikan: String(values.jenjangPendidikan || ""),
        npsn: String(values.npsn || "").trim(),
        alamat: String(values.alamat || "").trim(),
        namaKepalaSekolah: String(values.namaKepalaSekolah || "").trim(),
        nip: String(values.nip || "").trim(),
        logoData: String(values.logoData || ""),
        dashboardWelcomeImage: String(values.dashboardWelcomeImage || ""),
        dashboardWelcomeTitle: String(values.dashboardWelcomeTitle || "").trim(),
        dashboardWelcomeMessage: String(values.dashboardWelcomeMessage || "").trim(),
      };
      if (!normalized.namaSekolah || normalized.namaSekolah.length > 120) {
        throw new Error("Nama sekolah wajib diisi dan maksimal 120 karakter.");
      }
      if (!SCHOOL_EDUCATION_LEVELS.some((level) => level.value === normalized.jenjangPendidikan)) {
        throw new Error("Pilih jenjang pendidikan sekolah.");
      }
      if (normalized.logoData.length > 220000) throw new Error("Ukuran logo terlalu besar setelah kompresi.");
      if (normalized.dashboardWelcomeImage.length > 220000) throw new Error("Ukuran banner terlalu besar setelah kompresi.");
      if (!normalized.dashboardWelcomeTitle || normalized.dashboardWelcomeTitle.length > 100) {
        throw new Error("Judul sambutan wajib diisi dan maksimal 100 karakter.");
      }
      if (normalized.dashboardWelcomeMessage.length > 240) {
        throw new Error("Keterangan banner maksimal 240 karakter.");
      }
      const { identity } = await adminRequest("save-school-identity", normalized);
      setSchoolIdentity({ ...DEFAULT_SCHOOL_IDENTITY, ...identity });
      cacheSchoolName(identity.namaSekolah);
      setSchoolIdentityLoadError("");
      toastSuccess("Identitas sekolah berhasil disimpan.", { activityType: "update", resourceType: "school-identity" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const loadManagedUsers = useCallback(async () => (await adminRequest("list-users")).users, []);
  useEffect(() => {
    if (!user || !profile) {
      setHomeroomUsers([]);
      return;
    }
    let active = true;
    adminRequest("list-homeroom-users").then((result) => {
      if (active) setHomeroomUsers(Array.isArray(result.users) ? result.users : []);
    }).catch(() => {
      if (active) setHomeroomUsers([]);
    });
    return () => { active = false; };
  }, [user?.uid, profile?.uid, profile?.role, busy]);
  const loadTrashItems = async () => (await adminRequest("list-trash")).items;
  const loadActivityLogs = useCallback(async () => (await adminRequest("list-activity-logs")).logs, []);
  const clearActivityLogs = async () => adminRequest("clear-activity-logs");
  const runAdminMutation = async (action, values, successMessage) => {
    setBusy(true);
    try {
      await adminRequest(action, values);
      const event = {
        "create-user": { activityType: "create", resourceType: "account" },
        "update-user": { activityType: "update", resourceType: "account" },
        "delete-user": { activityType: "deactivate", resourceType: "account" },
        "restore-trash": { activityType: "restore", resourceType: "trash" },
        "permanently-delete-trash": { activityType: "permanent-delete", resourceType: "trash" },
      }[action];
      toastSuccess(successMessage, event);
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const saveOwnProfile = async (values) => {
    setBusy(true);
    try {
      const result = await adminRequest("update-own-profile", values);
      setProfile((previous) => ({ ...previous, ...result.profile }));
      toastSuccess("Profil berhasil diperbarui.", { activityType: "update", resourceType: "profile" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const saveManagedUser = (values) => runAdminMutation(
    values.uid ? "update-user" : "create-user",
    values,
    values.uid ? "Pengguna berhasil diperbarui." : "Pengguna berhasil ditambahkan.",
  );
  const resetManagedUserPassword = async (values) => {
    setBusy(true);
    try {
      const result = await adminRequest("reset-user-password", values);
      toastSuccess("Kata sandi pengguna berhasil direset.", { activityType: "update", resourceType: "account" });
      return result;
    } catch (error) {
      toastMessage(getError(error));
      return null;
    } finally { setBusy(false); }
  };
  const exportBackupData = () => adminRequest("export-backup");
  const restoreBackupDocuments = (collectionName, documents) => adminRequest("restore-backup-chunk", { collectionName, documents });
  const restoreBackupPhoto = (values) => photoStorageRequest("restore-backup-photo", values);
  const notifyBackupComplete = (documentCount, photoCount) => toastSuccess("Backup berhasil dibuat.", {
    activityType: "backup", resourceType: "backup", count: Math.min(documentCount + photoCount, 100000),
  });
  const notifyRestoreComplete = (documentCount, photoCount) => toastSuccess("Restore backup selesai.", {
    activityType: "restore", resourceType: "backup", count: Math.min(documentCount + photoCount, 100000),
  });
  const moveUserToTrash = (uid) => runAdminMutation("delete-user", { uid }, "Pengguna dinonaktifkan dan dipindahkan ke kotak sampah.");
  const restoreTrashItem = (trashId) => runAdminMutation("restore-trash", { trashId }, "Data berhasil dipulihkan.");
  const permanentlyDeleteTrashItem = (trashId) => runAdminMutation("permanently-delete-trash", { trashId }, "Data dihapus permanen.");
  const permanentlyDeleteTrashItems = async (trashIds) => {
    setBusy(true);
    let deleted = 0;
    let failed = 0;
    let firstFailure = "";
    try {
      for (let start = 0; start < trashIds.length; start += 200) {
        const result = await adminRequest("permanently-delete-trash-many", {
          trashIds: trashIds.slice(start, start + 200),
        });
        if (!Number.isInteger(result.deleted) || !Array.isArray(result.failures)) {
          throw new Error("Respons penghapusan kotak sampah tidak valid.");
        }
        deleted += result.deleted;
        failed += result.failures.length;
        firstFailure = firstFailure || result.failures[0]?.error || "";
      }
      const message = failed
        ? `${deleted} data dihapus permanen; ${failed} data gagal dihapus.${firstFailure ? ` ${firstFailure}` : ""}`
        : `${deleted} data dihapus permanen.`;
      if (deleted) toastSuccess(message, { activityType: "permanent-delete", resourceType: "trash", count: deleted });
      else toastMessage(message);
      return { deleted, failed };
    } catch (error) {
      const message = deleted
        ? `${deleted} data sudah dihapus permanen; penghapusan berikutnya gagal: ${getError(error)}`
        : getError(error);
      if (deleted) toastSuccess(message, { activityType: "permanent-delete", resourceType: "trash", count: deleted });
      else toastMessage(message);
      return { deleted, failed: Math.max(failed, 1) };
    } finally { setBusy(false); }
  };

  const updateStudentAndLinkedRecords = async (id, values) => {
    const previousStudent = data.siswa.find((student) => student.id === id);
    if (!previousStudent) {
      await updateDoc(doc(db, "siswa", id), { ...values, updatedAt: serverTimestamp() });
      return;
    }
    const allRelatedRecords = [
      ...data.nilai.map((record) => ({ collection: "nilai", record })),
      ...data.foto.map((record) => ({ collection: "foto", record })),
    ];
    const legacyRecords = allRelatedRecords.filter(({ record }) => !record.studentId && record.siswa === previousStudent.nama);
    const legacyNameIsUnique = data.siswa.filter((student) => student.nama === previousStudent.nama).length === 1;
    const hasDuplicateLegacyName = !legacyNameIsUnique && legacyRecords.length > 0;
    if (values.nama !== previousStudent.nama && hasDuplicateLegacyName) {
      throw new Error("Nama lama dipakai oleh beberapa siswa dan memiliki data terkait. Hubungkan data lama ke NIS yang benar sebelum mengganti nama.");
    }
    const classChanged = String(values.kelas || "").trim() !== String(previousStudent.kelas || "").trim();

    const recordsToUpdate = getStudentRecordsToRename(allRelatedRecords, previousStudent, data.siswa, values.nama);
    if (!recordsToUpdate.length) {
      const batch = writeBatch(db);
      batch.update(doc(db, "siswa", id), { ...values, updatedAt: serverTimestamp() });
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, id)), {
        studentId: id,
        tahunPelajaran: activeYear,
        kelas: values.kelas,
        status: values.statusSiswa || "Aktif",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      if (classChanged) {
        batch.set(doc(collection(db, "riwayat_siswa")), {
          studentId: id,
          studentNama: values.nama || previousStudent.nama || "",
          tahunPelajaran: activeYear,
          kelas: values.kelas,
          jenis: "Perubahan Kelas",
          detail: `Dari ${previousStudent.kelas} ke ${values.kelas}`,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        });
      }
      await batch.commit();
      return;
    }

    const chunkSize = 450;
    for (let start = 0; start < recordsToUpdate.length; start += chunkSize) {
      const chunk = recordsToUpdate.slice(start, start + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach(({ collection: name, record }) => {
        const changes = {
          studentId: id,
          updatedAt: serverTimestamp(),
        };
        if (Object.prototype.hasOwnProperty.call(record, "siswa")) changes.siswa = values.nama;
        batch.update(doc(db, name, record.id), changes);
      });
      if (start + chunk.length === recordsToUpdate.length) {
        batch.update(doc(db, "siswa", id), { ...values, updatedAt: serverTimestamp() });
        batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, id)), {
          studentId: id,
          tahunPelajaran: activeYear,
          kelas: values.kelas,
          status: values.statusSiswa || "Aktif",
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        }, { merge: true });
        if (classChanged) {
          batch.set(doc(collection(db, "riwayat_siswa")), {
            studentId: id,
            studentNama: values.nama || previousStudent.nama || "",
            tahunPelajaran: activeYear,
            kelas: values.kelas,
            jenis: "Perubahan Kelas",
            detail: `Dari ${previousStudent.kelas} ke ${values.kelas}`,
            createdAt: serverTimestamp(),
            createdBy: user.uid,
          });
        }
      }
      await batch.commit();
    }
  };

  const saveStudentPhoto = async (studentId, photo, replacement) => {
    const blob = await compressImage(photo.file);
    if (blob.size > 250 * 1024) throw new Error("Hasil kompresi foto melebihi batas maksimal 250 KB.");
    return uploadPhotoToR2(blob, {
      studentId,
      year,
      semester: photo.semester,
      ...(replacement?.id ? { replacePhotoId: replacement.id } : {}),
    });
  };

  const saveRecord = async (name, id, values, photoDrafts = {}, photoRemoveIds = [], photoReplacements = {}) => {
    if (isDemoMode && !((name === "siswa" || name === "alumni") && !id) && preventDemoMutation()) return;
    setBusy(true);
    let saveStage = "";
    let photoIncluded = false;
    let photoCleanupPending = false;
    let photoLabels = [];
    let activityEvent = null;
    try {
      assertDataSynced();
      if (name === "siswa") {
        const normalizedValues = Object.fromEntries(Object.entries(values)
          .map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]));
        const photosToSave = Object.entries(photoDrafts)
          .filter(([, file]) => Boolean(file))
          .map(([semester, file]) => ({ semester, file }));
        photoIncluded = photosToSave.length > 0;
        photoLabels = photosToSave.map((photo) => photo.semester);
        if (photosToSave.some((photo) => !["Semester 1", "Semester 2"].includes(photo.semester))) {
          throw new Error("Semester foto tidak valid.");
        }
        if (!isValidNumericField(normalizedValues.nis)) throw new Error("NIS harus berisi 1–10 digit angka.");
        const profileError = getStudentProfileValidationError(normalizedValues);
        if (profileError) throw new Error(profileError);
        if (normalizedValues.no_hp_wali && !/^\d+$/.test(normalizedValues.no_hp_wali)) {
          throw new Error("Nomor HP wali hanya boleh berisi angka.");
        }
        if (!isValidIsoDate(normalizedValues.tanggal_lahir)) throw new Error("Tanggal lahir tidak valid.");
        if (normalizedValues.tanggal_masuk && !isValidIsoDate(normalizedValues.tanggal_masuk)) {
          throw new Error("Tanggal masuk sekolah tidak valid.");
        }
        saveStage = "validasi NIS pada layanan administrator";
        const duplicateNis = await adminRequest("check-student-nis", {
          nis: normalizedValues.nis,
          ...(id ? { excludeStudentId: id } : {}),
        });
        if (duplicateNis.exists) {
          throw new Error("NIS tersebut sudah digunakan siswa atau alumni lain.");
        }
        const studentValues = {
          ...normalizedValues,
          status_data: isStudentComplete(normalizedValues) ? "Lengkap" : "Belum Lengkap",
        };
        let studentId = id;
        if (id) {
          saveStage = "penyimpanan siswa dan data terkait di Firestore";
          await updateStudentAndLinkedRecords(id, studentValues);
        }
        else {
          const studentRef = doc(collection(db, name));
          const batch = writeBatch(db);
          batch.set(studentRef, { ...studentValues, createdAt: serverTimestamp(), createdBy: user.uid });
          batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, studentRef.id)), {
            studentId: studentRef.id,
            tahunPelajaran: activeYear,
            kelas: studentValues.kelas,
            status: studentValues.statusSiswa || "Aktif",
            createdAt: serverTimestamp(),
            createdBy: user.uid,
          });
          saveStage = "penyimpanan siswa dan penempatan kelas di Firestore";
          await batch.commit();
          studentId = studentRef.id;
        }
        activityEvent = { activityType: id ? "update" : "create", resourceType: "student" };
        const uploadedPhotos = [];
        const replacedPhotoIds = new Set();
        for (const photo of photosToSave) {
          try {
            const result = await saveStudentPhoto(studentId, photo, photoReplacements[photo.semester]);
            if (result.photoId) replacedPhotoIds.add(result.photoId);
            photoCleanupPending = photoCleanupPending || result.cleanupPending === true;
            uploadedPhotos.push(photo.semester);
          } catch (error) {
            setModal(null);
            const uploadedMessage = uploadedPhotos.length
              ? `Foto ${uploadedPhotos.join(" dan ")} berhasil diunggah, tetapi foto ${photo.semester} gagal: `
              : "Foto gagal diunggah: ";
            toastSuccess(`Data siswa tersimpan. ${uploadedMessage}${getError(error)}`, activityEvent);
            return;
          }
        }
        const photoIdsToRemove = [...new Set(photoRemoveIds)].filter((photoId) => !replacedPhotoIds.has(photoId));
        if (photoIdsToRemove.length) {
          saveStage = "penghapusan foto semester lama";
          await adminRequest("trash-records", { collectionName: "foto", recordIds: photoIdsToRemove });
        }
        if (photoCleanupPending) {
          toastMessage("Data siswa tersimpan, tetapi berkas foto lama belum dapat dibersihkan.");
        }
      } else if (name === "nilai") {
        const scoreValue = parseScoreInput(values.nilai);
        if (!Number.isFinite(scoreValue) || !isValidScoreInput(values.nilai, 1)) {
          throw new Error("Nilai harus berupa angka antara 0 dan 100.");
        }
        const student = data.siswa.find((item) => item.id === values.studentId);
        const existingGrade = id && data.nilai.some((item) => item.id === id);
        if (!student || (!isActiveStudent(student) && !existingGrade)) throw new Error("Pilih siswa yang masih terdaftar.");
        const subjectName = String(values.mata_pelajaran || "").trim();
        const subject = subjectRecords.find((item) => item.nama === subjectName);
        if (!subject && !id) throw new Error("Pilih mata pelajaran yang masih terdaftar.");
        const duplicate = data.nilai.find((item) => item.id !== id
          && recordBelongsToStudent(item, { id: values.studentId }, data.siswa)
          && item.mata_pelajaran === subjectName
          && (item.jenis_nilai || "Ujian Semester") === (values.jenis_nilai || "Ujian Semester")
          && item.semester === values.semester);
        if (duplicate) throw new Error("Nilai dengan siswa, mapel, jenis, dan semester tersebut sudah ada. Edit data yang ada, bukan menambahkan duplikat.");
        const payload = {
          ...values,
          studentId: student.id,
          kelas: id && existingGrade ? data.nilai.find((item) => item.id === id)?.kelas || student.kelas : student.kelas,
          mata_pelajaran: subject?.nama || subjectName,
          ...(subject ? { mataPelajaranId: subject.id } : {}),
          nilai: scoreValue,
          updatedAt: serverTimestamp(),
        };
        if (id) await updateDoc(doc(db, name, id), payload);
        else await addDoc(collection(db, name), { ...payload, createdAt: serverTimestamp(), createdBy: user.uid });
        activityEvent = { activityType: id ? "update" : "create", resourceType: "grade" };
      } else if (name === "absensi") {
        if (!isValidIsoDate(values.tanggal)) throw new Error("Tanggal absensi tidak valid.");
        const selectedYear = academicYears.find((item) => item.tahun === year);
        if (selectedYear && isValidAcademicYearRange(selectedYear.tanggalMulai, selectedYear.tanggalAkhir)
          && academicYearForDate(values.tanggal, academicYears) !== year) {
          throw new Error(`Tanggal absensi harus berada dalam rentang tahun pelajaran ${year}.`);
        }
        const student = data.siswa.find((item) => item.id === values.studentId);
        const existingAttendance = id && data.absensi.some((item) => item.id === id);
        if (!student || (!isActiveStudent(student) && !existingAttendance)) throw new Error("Pilih siswa yang masih terdaftar.");
        const duplicate = data.absensi.find((item) => item.id !== id
          && item.tanggal === values.tanggal
          && recordBelongsToStudent(item, student, data.siswa));
        if (duplicate) throw new Error("Absensi siswa pada tanggal tersebut sudah tercatat.");
        const payload = {
          ...values,
          siswa: student.nama,
          kelas: id && existingAttendance ? data.absensi.find((item) => item.id === id)?.kelas || student.kelas : student.kelas,
          tahunPelajaran: year,
          updatedAt: serverTimestamp(),
        };
        if (id) await updateDoc(doc(db, name, id), payload);
        else await addDoc(collection(db, name), { ...payload, createdAt: serverTimestamp(), createdBy: user.uid });
        activityEvent = { activityType: id ? "update" : "create", resourceType: "attendance" };
      } else if (name === "alumni") {
        const normalizedValues = Object.fromEntries(Object.entries(values)
          .map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]));
        const alumniValues = {
          ...normalizedValues,
          kelas: String(normalizedValues.kelasTerakhir || normalizedValues.kelas || "").trim(),
          kelasTerakhir: String(normalizedValues.kelasTerakhir || normalizedValues.kelas || "").trim(),
        };
        const profileError = getStudentProfileValidationError(alumniValues);
        if (profileError) throw new Error(profileError);
        if (!isValidNumericField(alumniValues.nis)) throw new Error("NIS alumni harus berisi 1–10 digit angka.");
        if (!alumniValues.nama || !alumniValues.kelasTerakhir) throw new Error("Nama dan kelas terakhir wajib diisi.");
        if (!isValidAcademicYear(alumniValues.tahunLulus)) throw new Error("Tahun lulus harus berupa rentang tahun pelajaran yang valid.");
        if (alumniValues.tanggal_lahir && !isValidIsoDate(alumniValues.tanggal_lahir)) {
          throw new Error("Tanggal lahir alumni tidak valid.");
        }
        if (alumniValues.tanggal_masuk && !isValidIsoDate(alumniValues.tanggal_masuk)) {
          throw new Error("Tanggal masuk sekolah tidak valid.");
        }
        alumniValues.status_data = isStudentComplete(alumniValues) ? "Lengkap" : "Belum Lengkap";
        const existingAlumni = id ? data.alumni.find((item) => item.id === id) : null;
        const duplicateNis = await adminRequest("check-student-nis", {
          nis: alumniValues.nis,
          ...(id ? { excludeAlumniId: id } : {}),
          ...(existingAlumni?.sourceStudentId ? { excludeStudentId: existingAlumni.sourceStudentId } : {}),
        });
        if (duplicateNis.exists) {
          throw new Error("NIS tersebut sudah digunakan siswa atau alumni lain.");
        }
        const payload = { ...alumniValues, sumber: existingAlumni?.sumber || "manual", updatedAt: serverTimestamp() };
        if (id) await updateDoc(doc(db, name, id), payload);
        else await addDoc(collection(db, name), { ...payload, createdAt: serverTimestamp(), createdBy: user.uid });
        activityEvent = { activityType: id ? "update" : "create", resourceType: "alumni" };
      } else {
        const payload = { ...values, updatedAt: serverTimestamp() };
        if (id) await updateDoc(doc(db, name, id), payload);
        else await addDoc(collection(db, name), { ...payload, createdAt: serverTimestamp(), createdBy: user.uid });
        const resourceType = { foto: "photo" }[name];
        if (resourceType) activityEvent = { activityType: id ? "update" : "create", resourceType };
      }
      setModal(null);
      const successMessage = photoIncluded
        ? `Data siswa dan foto ${photoLabels.join(" dan ")} berhasil disimpan.`
        : id ? "Perubahan berhasil disimpan." : "Data berhasil ditambahkan.";
      toastSuccess(photoCleanupPending
        ? `${successMessage} Berkas foto lama masih perlu dibersihkan.`
        : successMessage, activityEvent);
    } catch (error) {
      const errorMessage = getError(error);
      const isPermissionError = String(error?.code || "").includes("permission-denied")
        || errorMessage.toLowerCase().includes("missing or insufficient permissions");
      toastMessage(name === "nilai"
        ? getGradeSaveError(error)
        : name === "siswa" && isPermissionError
          ? `${errorMessage} (tahap: ${saveStage || "penyimpanan data siswa"})`
          : errorMessage);
    }
    finally { setBusy(false); }
  };
  const saveAttendanceBulk = async (rows) => {
    if (!rows?.length) return;
    setBusy(true);
    try {
      assertDataSynced();
      const result = await adminRequest("save-attendance-bulk", { rows, year });
      if (result.saved !== rows.length) throw new Error("Jumlah absensi hasil penyimpanan tidak sesuai.");
      setModal(null);
      toastSuccess(`${rows.length} absensi berhasil disimpan.`, { activityType: "create", resourceType: "attendance", count: rows.length });
    } catch (error) {
      toastMessage(getError(error));
    } finally {
      setBusy(false);
    }
  };
  const trashRecordChunks = async (collectionName, recordIds) => {
    const chunkSize = collectionName === "siswa" ? 2 : 5;
    let moved = 0;
    for (let index = 0; index < recordIds.length; index += chunkSize) {
      const chunk = recordIds.slice(index, index + chunkSize);
      const result = await adminRequest("trash-records", { collectionName, recordIds: chunk });
      moved += Number(result?.moved || 0);
    }
    return moved;
  };
  const removeRecord = async (name, record) => {
    if (preventDemoMutation()) return;
    setBusy(true);
    try {
      assertDataSynced();
      await adminRequest("trash-records", { collectionName: name, recordIds: [record.id] });
      setModal(null);
      toastSuccess("Data dipindahkan ke kotak sampah. Anda dapat memulihkannya dari Pengaturan.", {
        activityType: "move",
        resourceType: { siswa: "student", alumni: "alumni", nilai: "grade", foto: "photo", absensi: "attendance" }[name] || "trash",
      });
    } catch (error) { toastMessage(getError(error)); }
    finally { setBusy(false); }
  };
  const removeMovementRecords = async (recordIds) => {
    if (!isAdmin) {
      toastMessage("Hanya administrator yang dapat menghapus riwayat pergerakan.");
      return false;
    }
    if (!Array.isArray(recordIds) || !recordIds.length || recordIds.length > 200) {
      toastMessage("Pilih antara 1 sampai 200 riwayat pergerakan.");
      return false;
    }
    setBusy(true);
    try {
      await trashRecordChunks("riwayat_siswa", recordIds);
      toastSuccess(`${recordIds.length} riwayat pergerakan dipindahkan ke kotak sampah.`, {
        activityType: "move",
        resourceType: "trash",
        count: recordIds.length,
      });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const removeStudents = async (studentIds) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      assertDataSynced();
      const moved = await trashRecordChunks("siswa", studentIds);
      if (moved) toastSuccess(`${moved} siswa dipindahkan ke kotak sampah.`, { activityType: "move", resourceType: "student", count: moved });
      else toastMessage("Tidak ada siswa yang dipindahkan ke kotak sampah.");
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const moveStudentsToClass = async (studentIds, targetClass) => {
    if (preventDemoMutation()) return false;
    let movedCount = 0;
    setBusy(true);
    try {
      if (!isAdmin) throw new Error("Hanya administrator yang dapat memindahkan siswa.");
      if (year !== activeYear) throw new Error("Pindah kelas hanya tersedia pada tahun pelajaran aktif.");
      if (!studentIds.length || studentIds.length > 200) {
        throw new Error("Pilih antara 1 sampai 200 siswa untuk pindah kelas.");
      }
      assertDataSynced();
      const destination = classes.find((item) => item.nama === targetClass);
      if (!destination) throw new Error("Kelas tujuan tidak terdaftar pada tahun pelajaran aktif.");
      const selectedIds = new Set(studentIds);
      const selectedStudents = data.siswa.filter((student) => selectedIds.has(student.id) && isActiveStudent(student));
      if (selectedStudents.length !== selectedIds.size) {
        throw new Error("Sebagian siswa yang dipilih sudah tidak tersedia pada roster aktif. Muat ulang data lalu coba lagi.");
      }
      const movements = selectedStudents.map((student) => {
        const enrollment = data.penempatan_siswa.find((item) =>
          item.studentId === student.id && item.tahunPelajaran === activeYear);
        const sourceClass = enrollment?.kelas || student.kelas || "";
        return { student, sourceClass };
      }).filter(({ sourceClass }) => sourceClass !== targetClass);
      if (!movements.length) {
        toastMessage("Semua siswa terpilih sudah berada di kelas tujuan.");
        return false;
      }
      for (let start = 0; start < movements.length; start += 150) {
        const chunk = movements.slice(start, start + 150);
        const batch = writeBatch(db);
        chunk.forEach(({ student, sourceClass }) => {
          batch.update(doc(db, "siswa", student.id), {
            kelas: targetClass,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, student.id)), {
            studentId: student.id,
            tahunPelajaran: activeYear,
            kelas: targetClass,
            status: "Aktif",
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          }, { merge: true });
          batch.set(doc(collection(db, "riwayat_siswa")), {
            studentId: student.id,
            studentNama: student.nama || "",
            tahunPelajaran: activeYear,
            kelas: targetClass,
            jenis: "Perubahan Kelas",
            detail: `Dari ${sourceClass || "belum ditetapkan"} ke ${targetClass}`,
            createdAt: serverTimestamp(),
            createdBy: user.uid,
          });
        });
        await batch.commit();
        movedCount += chunk.length;
      }
      toastSuccess(`${movedCount} siswa berhasil dipindah ke ${targetClass}.`, {
        activityType: "move-class", resourceType: "student", count: movedCount,
      });
      return true;
    } catch (error) {
      const message = movedCount
        ? `${movedCount} siswa berhasil dipindah sebelum proses terhenti: ${getError(error)}`
        : getError(error);
      if (movedCount) {
        toastSuccess(message, { activityType: "move-class", resourceType: "student", count: movedCount });
      } else toastMessage(message);
      return false;
    } finally { setBusy(false); }
  };
  const removeRecords = async (collectionName, recordIds, label) => {
    if (preventDemoMutation()) return false;
    if (!recordIds.length || recordIds.length > 200) {
      toastMessage(`Pilih antara 1 sampai 200 ${label} untuk dihapus sekaligus.`);
      return false;
    }
    setBusy(true);
    try {
      assertDataSynced();
      const moved = await trashRecordChunks(collectionName, recordIds);
      if (moved) toastSuccess(`${moved} ${label} dipindahkan ke kotak sampah.`, {
        activityType: "move",
        resourceType: { siswa: "student", alumni: "alumni", nilai: "grade", foto: "photo", absensi: "attendance" }[collectionName] || "trash",
        count: moved,
      });
      else toastMessage(`Tidak ada ${label} yang dipindahkan ke kotak sampah.`);
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };
  const removeGrades = async (gradeIds) => {
    if (preventDemoMutation()) return false;
    if (!gradeIds.length || gradeIds.length > 200) {
      toastMessage("Pilih antara 1 sampai 200 nilai untuk dihapus sekaligus.");
      return false;
    }
    setBusy(true);
    try {
      assertDataSynced();
      const moved = await trashRecordChunks("nilai", gradeIds);
      if (moved) toastSuccess(`${moved} nilai dipindahkan ke kotak sampah.`, { activityType: "move", resourceType: "grade", count: moved });
      else toastMessage("Tidak ada nilai yang dipindahkan ke kotak sampah.");
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const saveStudentTransfer = async (student, values) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      assertDataSynced();
      if (!activeStudents.some((item) => item.id === student.id)) throw new Error("Siswa ini sudah tidak aktif.");
      const pindahTanggal = String(values.pindahTanggal || "").trim();
      const sekolahTujuan = String(values.sekolahTujuan || "").trim();
      const alasanPindah = String(values.alasanPindah || "").trim();
      if (!isValidIsoDate(pindahTanggal)) throw new Error("Tanggal pindah tidak valid.");
      if (!sekolahTujuan || !alasanPindah) throw new Error("Sekolah tujuan dan alasan pindah wajib diisi.");
      const batch = writeBatch(db);
      batch.update(doc(db, "siswa", student.id), {
        statusSiswa: "Pindah", pindahTanggal, sekolahTujuan, alasanPindah, updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, student.id)), {
        studentId: student.id,
        tahunPelajaran: activeYear,
        kelas: student.kelas,
        status: "Pindah",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      batch.set(doc(collection(db, "riwayat_siswa")), {
        studentId: student.id,
        studentNama: student.nama || "",
        tahunPelajaran: activeYear,
        kelas: student.kelas || "",
        jenis: "Pindah",
        detail: `${sekolahTujuan} · ${alasanPindah}`,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      await batch.commit();
      if (selectedId === student.id) setSelectedId(activeStudents.find((item) => item.id !== student.id)?.id || "");
      setModal(null);
      toastSuccess(`${student.nama} dipindahkan ke arsip siswa pindah.`, { activityType: "transfer", resourceType: "student" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const reactivateTransferredStudent = async (student) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      assertDataSynced();
      if (!data.siswa.some((item) => item.id === student.id && item.statusSiswa === "Pindah")) {
        throw new Error("Siswa ini tidak ditemukan di arsip siswa pindah.");
      }
      const batch = writeBatch(db);
      batch.update(doc(db, "siswa", student.id), {
        statusSiswa: "Aktif",
        pindahTanggal: deleteField(),
        sekolahTujuan: deleteField(),
        alasanPindah: deleteField(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, student.id)), {
        studentId: student.id,
        tahunPelajaran: activeYear,
        kelas: student.kelas,
        status: "Aktif",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      batch.set(doc(collection(db, "riwayat_siswa")), {
        studentId: student.id,
        studentNama: student.nama || "",
        tahunPelajaran: activeYear,
        kelas: student.kelas || "",
        jenis: "Aktif Kembali",
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      await batch.commit();
      setModal(null);
      toastSuccess(`${student.nama} berhasil diaktifkan kembali.`, { activityType: "reactivate", resourceType: "student" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const saveStudentExit = async (student, values) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      assertDataSynced();
      if (!activeStudents.some((item) => item.id === student.id)) throw new Error("Siswa ini sudah tidak aktif.");
      const keluarTanggal = String(values.keluarTanggal || "").trim();
      const alasanKeluar = String(values.alasanKeluar || "").trim();
      if (!isValidIsoDate(keluarTanggal)) throw new Error("Tanggal keluar tidak valid.");
      if (!alasanKeluar) throw new Error("Alasan keluar wajib diisi.");
      const batch = writeBatch(db);
      batch.update(doc(db, "siswa", student.id), {
        statusSiswa: "Keluar",
        keluarTanggal,
        alasanKeluar,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, student.id)), {
        studentId: student.id,
        tahunPelajaran: activeYear,
        kelas: student.kelas,
        status: "Keluar",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      batch.set(doc(collection(db, "riwayat_siswa")), {
        studentId: student.id,
        studentNama: student.nama || "",
        tahunPelajaran: activeYear,
        kelas: student.kelas || "",
        jenis: "Keluar",
        detail: `${formatDateId(keluarTanggal)} · ${alasanKeluar}`,
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      await batch.commit();
      if (selectedId === student.id) setSelectedId(activeStudents.find((item) => item.id !== student.id)?.id || "");
      setModal(null);
      toastSuccess(`${student.nama} dipindahkan ke arsip siswa keluar.`, { activityType: "exit", resourceType: "student" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const reactivateExitedStudent = async (student) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      assertDataSynced();
      if (!data.siswa.some((item) => item.id === student.id && item.statusSiswa === "Keluar")) {
        throw new Error("Siswa ini tidak ditemukan di arsip siswa keluar.");
      }
      const batch = writeBatch(db);
      batch.update(doc(db, "siswa", student.id), {
        statusSiswa: "Aktif",
        keluarTanggal: deleteField(),
        alasanKeluar: deleteField(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, student.id)), {
        studentId: student.id,
        tahunPelajaran: activeYear,
        kelas: student.kelas,
        status: "Aktif",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      batch.set(doc(collection(db, "riwayat_siswa")), {
        studentId: student.id,
        studentNama: student.nama || "",
        tahunPelajaran: activeYear,
        kelas: student.kelas || "",
        jenis: "Aktif Kembali",
        detail: "Diaktifkan kembali dari arsip siswa keluar",
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      await batch.commit();
      setModal(null);
      toastSuccess(`${student.nama} berhasil diaktifkan kembali.`, { activityType: "reactivate", resourceType: "student" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const graduateStudent = async (student) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      assertDataSynced();
      if (!activeStudents.some((item) => item.id === student.id)) throw new Error("Siswa ini sudah tidak aktif.");
      if (year !== activeYear) throw new Error("Kelulusan hanya dapat dicatat pada tahun pelajaran yang aktif.");
      const gradeLevels = getClassGradeLevels(schoolIdentity.jenjangPendidikan);
      const selectedYearClasses = getClassesForYear(classRecords, activeYear);
      const classRecord = selectedYearClasses.find((item) => String(item.nama || "").trim().toLocaleLowerCase()
        === String(student.kelas || "").trim().toLocaleLowerCase());
      if (!classRecord) throw new Error(`Kelas ${student.kelas || "siswa"} belum terdaftar pada tahun pelajaran ${year}.`);
      if (!isStudentInFinalGrade(student, selectedYearClasses, gradeLevels)) {
        throw new Error(`Siswa belum berada di kelas akhir. Hanya siswa tingkat ${gradeLevels[gradeLevels.length - 1] || "akhir"} yang dapat diluluskan.`);
      }
      const tahunLulus = activeYear;
      const duplicate = await adminRequest("check-student-nis", {
        nis: String(student.nis || ""),
        excludeStudentId: student.id,
      });
      if (duplicate.exists) {
        throw new Error("NIS ini sudah terdaftar di Data Alumni.");
      }
      const { id: sourceStudentId, ...studentData } = student;
      const alumniRef = doc(collection(db, "alumni"));
      const batch = writeBatch(db);
      batch.set(alumniRef, {
        ...studentData,
        sourceStudentId,
        kelasTerakhir: student.kelas || "",
        tahunLulus,
        sumber: "kelulusan",
        graduatedAt: serverTimestamp(),
        graduatedBy: user.uid,
      });
      batch.update(doc(db, "siswa", sourceStudentId), {
        statusSiswa: "Lulus", tahunLulus, updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, sourceStudentId)), {
        studentId: sourceStudentId,
        tahunPelajaran: activeYear,
        kelas: student.kelas,
        status: "Lulus",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      batch.set(doc(collection(db, "riwayat_siswa")), {
        studentId: sourceStudentId,
        studentNama: student.nama || "",
        tahunPelajaran: activeYear,
        kelas: student.kelas || "",
        jenis: "Lulus",
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      await batch.commit();
      if (selectedId === sourceStudentId) setSelectedId(activeStudents.find((item) => item.id !== sourceStudentId)?.id || "");
      setModal(null);
      toastSuccess(`${student.nama} berhasil ditambahkan ke Data Alumni.`, { activityType: "graduate", resourceType: "student" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const reactivateAlumni = async (alumni) => {
    if (preventDemoMutation()) return false;
    setBusy(true);
    try {
      if (!isAdmin) throw new Error("Hanya Admin yang dapat mengaktifkan kembali alumni.");
      assertDataSynced();
      const nis = String(alumni.nis || "").trim();
      const kelas = String(alumni.kelasTerakhir || alumni.kelas || "").trim();
      if (!isValidNumericField(nis) || !String(alumni.nama || "").trim() || !kelas) {
        throw new Error("Data NIS, nama, atau kelas terakhir alumni belum lengkap.");
      }
      if (!["Laki-laki", "Perempuan"].includes(alumni.jenis_kelamin)
        || !String(alumni.tempat_lahir || "").trim()
        || !isValidIsoDate(alumni.tanggal_lahir)) {
        throw new Error("Lengkapi jenis kelamin, tempat lahir, dan tanggal lahir pada data alumni sebelum mengaktifkan kembali.");
      }
      const duplicate = await adminRequest("check-student-nis", {
        nis,
        excludeAlumniId: alumni.id,
        ...(alumni.sourceStudentId ? { excludeStudentId: alumni.sourceStudentId } : {}),
      });
      if (duplicate.exists) throw new Error("NIS tersebut sudah digunakan siswa atau alumni lain.");

      const studentData = Object.fromEntries(STUDENT_TEMPLATE_FIELDS.map(({ key }) => [
        key,
        key === "kelas" ? kelas : String(alumni[key] ?? ""),
      ]));
      studentData.nama_wali = String(alumni.nama_wali || "");
      studentData.no_hp_wali = String(alumni.no_hp_wali || "");
      studentData.status_data = isStudentComplete(studentData) ? "Lengkap" : "Belum Lengkap";
      const sourceStudentId = alumni.sourceStudentId || "";
      const existingStudent = sourceStudentId
        ? data.siswa.find((item) => item.id === sourceStudentId)
        : null;
      const studentRef = sourceStudentId
        ? doc(db, "siswa", sourceStudentId)
        : doc(collection(db, "siswa"));
      const batch = writeBatch(db);
      if (existingStudent) {
        batch.update(studentRef, {
          ...studentData,
          statusSiswa: "Aktif",
          tahunLulus: deleteField(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(studentRef, {
          ...studentData,
          statusSiswa: "Aktif",
          createdAt: serverTimestamp(),
          createdBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      batch.delete(doc(db, "alumni", alumni.id));
      batch.set(doc(db, "penempatan_siswa", placementDocumentId(activeYear, studentRef.id)), {
        studentId: studentRef.id,
        tahunPelajaran: activeYear,
        kelas,
        status: "Aktif",
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      }, { merge: true });
      batch.set(doc(collection(db, "riwayat_siswa")), {
        studentId: studentRef.id,
        studentNama: alumni.nama || "",
        tahunPelajaran: activeYear,
        kelas,
        jenis: "Aktif Kembali",
        detail: "Diaktifkan kembali dari Data Alumni",
        createdAt: serverTimestamp(),
        createdBy: user.uid,
      });
      await batch.commit();
      setModal(null);
      toastSuccess(`${alumni.nama} berhasil dikembalikan ke Data Siswa.`, { activityType: "reactivate", resourceType: "student" });
      return true;
    } catch (error) {
      toastMessage(getError(error));
      return false;
    } finally { setBusy(false); }
  };

  const openGraduateStudent = (student) => {
    if (year !== activeYear) {
      toastMessage("Kelulusan hanya dapat dicatat pada tahun pelajaran yang aktif.");
      return;
    }
    const gradeLevels = getClassGradeLevels(schoolIdentity.jenjangPendidikan);
    const selectedYearClasses = getClassesForYear(classRecords, activeYear);
    const classRecord = selectedYearClasses.find((item) => String(item.nama || "").trim().toLocaleLowerCase()
      === String(student.kelas || "").trim().toLocaleLowerCase());
    if (!classRecord) {
      toastMessage(`Kelas ${student.kelas || "siswa"} belum terdaftar pada tahun pelajaran ${year}.`);
      return;
    }
    if (!isStudentInFinalGrade(student, selectedYearClasses, gradeLevels)) {
      toastMessage(`Siswa belum berada di kelas akhir. Hanya siswa tingkat ${gradeLevels[gradeLevels.length - 1] || "akhir"} yang dapat diluluskan.`);
      return;
    }
    setModal({ type: "graduate", record: student });
  };

  const saveSemester = async ({ student, semester, scores, subjects: targetSubjects = subjectRecords }) => {
    if (preventDemoMutation()) return;
    setBusy(true);
    try {
      assertDataSynced();
      if (!targetSubjects.length) throw new Error("Belum ada mata pelajaran untuk jenjang kelas siswa ini.");
      const subjectWithoutReference = targetSubjects.find((subject) => !subject?.id);
      if (subjectWithoutReference) {
        throw new Error(`Mata pelajaran ${subjectWithoutReference.nama || "tanpa nama"} tidak memiliki referensi dokumen yang valid.`);
      }
      if (profile?.role === "Guru") {
        const assignedClasses = Array.isArray(profile.kelasIds) && profile.kelasIds.length
          ? profile.kelasIds
          : (typeof profile.kelas === "string" && profile.kelas.trim() ? [profile.kelas.trim()] : []);
        if (!assignedClasses.includes(student.kelas)) {
          throw new Error(`Guru belum ditugaskan ke kelas ${student.kelas || "siswa ini"}.`);
        }
      }
      if (!data.siswa.some((item) => item.id === student.id && isActiveStudent(item))) {
        throw new Error("Siswa ini sudah tidak aktif dan tidak dapat menerima nilai baru.");
      }
      if (scores.length !== targetSubjects.length || scores.some((score) => String(score ?? "").trim() === ""
        || /[.,]$/.test(String(score)) || !isValidScoreInput(score, 2))) {
        throw new Error("Semua nilai harus berupa angka antara 0 dan 100.");
      }
      const current = filterByYear(data.nilai, year).filter((item) => recordBelongsToStudent(item, student, data.siswa)
        && item.semester?.startsWith(semester)
      );
      const rows = targetSubjects.map((subject, index) => {
        const primaryRecords = current.filter((item) => item.mata_pelajaran === subject.nama
          && (!item.jenis_nilai || item.jenis_nilai === "Ujian Semester"));
        if (primaryRecords.length > 1) throw new Error(`Terdapat beberapa nilai Ujian Semester untuk ${subject.nama}. Hapus atau gabungkan duplikat sebelum menyimpan rekap.`);
        const existing = primaryRecords[0] || null;
        return {
          id: existing?.id,
          studentId: student.id,
          kelas: existing?.kelas || student.kelas,
          mata_pelajaran: subject.nama,
          ...(subject.id ? { mataPelajaranId: subject.id } : {}),
          jenis_nilai: existing?.jenis_nilai || "Ujian Semester",
          nilai: parseScoreInput(scores[index]),
          semester: makeSemester(semester.slice(-1), year),
          tahunPelajaran: year,
        };
      });
      const batch = writeBatch(db);
      rows.forEach((row) => {
        const { id, ...values } = row;
        if (id) batch.update(doc(db, "nilai", id), { ...values, updatedAt: serverTimestamp() });
        else batch.set(doc(collection(db, "nilai")), { ...values, createdAt: serverTimestamp(), createdBy: user.uid });
      });
      await batch.commit();
      setModal(null);
      toastSuccess(`${semester} berhasil disimpan.`, { activityType: "update", resourceType: "grade", count: rows.length });
    } catch (error) { toastMessage(getGradeSaveError(error)); }
    finally { setBusy(false); }
  };

  const removeSemester = async (rows) => {
    if (preventDemoMutation()) return;
    setBusy(true);
    try {
      assertDataSynced();
      const moved = await trashRecordChunks("nilai", rows.map((item) => item.id));
      setModal(null);
      if (moved) toastSuccess(`${moved} nilai dipindahkan ke kotak sampah.`, { activityType: "move", resourceType: "grade", count: moved });
      else toastMessage("Tidak ada nilai yang dipindahkan ke kotak sampah.");
    } catch (error) { toastMessage(getError(error)); }
    finally { setBusy(false); }
  };

  if (!isFirebaseConfigured) return <div className="setup-notice"><div className="notice-icon"><CircleHelp size={25} /></div><span className="eyebrow">KONFIGURASI DIPERLUKAN</span><h1>Hubungkan proyek Firebase</h1><p>Isi nilai Firebase pada file <code>.env</code> menggunakan panduan di <code>.env.example</code>, lalu jalankan ulang server lokal.</p></div>;
  if (!authReady) return <LoadingSkeleton label="Memuat sesi aman..." />;
  if (!user || !profile) return <Login onLogin={handleLogin} busy={loginBusy} error={loginError} />;
  if (!dataReady) return <LoadingSkeleton label="Menyinkronkan data Firestore..." />;

  const openStudent = (student = null) => {
    if (isDemoMode && student && preventDemoMutation()) return;
    setModal({ type: "student", record: student });
  };
  const previewStudent = (record) => setModal({ type: "student-preview", record });
  const previewAlumni = (record) => setModal({
    type: "student-preview",
    alumniPreview: true,
    record: { ...record, kelas: record.kelasTerakhir || record.kelas || "" },
  });
  const openGrade = (grade = null, student = null) => {
    if (preventDemoMutation()) return;
    setModal({ type: "grade", record: grade, presetStudent: grade ? null : student });
  };
  const previewGrade = (record) => setModal({ type: "grade-preview", record });
  const openAttendance = (record = null) => {
    if (preventDemoMutation()) return;
    if (!record && year !== activeYear) {
      toastMessage("Absensi baru hanya dapat dicatat pada tahun pelajaran aktif.");
      return;
    }
    setModal({ type: "attendance", record });
  };
  const previewAttendance = (record) => setModal({ type: "attendance-preview", record });
  const openSemesterEditor = (semester, rows = []) => { if (!preventDemoMutation()) setModal({ type: "semester", semester, rows, student: activeStudent }); };
  const openSemesterView = (semester, rows) => setModal({ type: "semester-view", semester, rows, student: activeStudent });
  const openSemesterDelete = (semester, rows) => { if (!preventDemoMutation()) setModal({ type: "confirm-semester", semester, rows }); };
  const openPhoto = (semester, studentId = activeStudent?.id) => {
    if (preventDemoMutation()) return;
    const targetStudent = displayData.siswa.find((item) => item.id === studentId) || activeStudent;
    if (targetStudent) setModal({ type: "student", record: targetStudent, focusPhoto: semester });
    else {
      setTab("siswa");
      toastMessage("Pilih atau tambahkan siswa untuk mengunggah foto semester.");
    }
  };
  const openClasses = () => setTab("classes");
  const openSubjects = () => setTab("subjects");
  const openTransferred = () => setTab("transferred");
  const openExited = () => setTab("exited");
  const openAcademicYear = () => setModal({ type: "academic-year" });
  const openDelete = (name, record, label) => { if (!preventDemoMutation()) setModal({ type: "confirm", name, record, label }); };
  const teacherName = profile.nama || "Guru";
  const teacherRole = profile.role === "Guru"
    ? `${(profile.kelasIds || (profile.kelas ? [profile.kelas] : [])).length} kelas ditugaskan`
    : "Administrator";
  const yearOptions = availableYears.map((value) => ({
    value,
    label: value,
  }));
  const classCount = classes.length || new Set(activeStudents.map((item) => item.kelas).filter(Boolean)).size;
  const header = <header className="topbar">
    <button className="mobile-menu icon-btn" type="button" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="Buka menu" aria-controls="app-sidebar" aria-expanded={sidebarOpen}><Menu size={20} /></button>
    <div className="top-brand"><BookOpen size={35} strokeWidth={2.2} /><div><b>Buku Induk Digital</b></div></div>
    <div className="top-actions"><div className="year-picker"><CustomSelect className="year-select" ariaLabel="Tahun Pelajaran" value={year} onChange={(event) => setYear(event.target.value)} options={yearOptions} /></div>
      <div className="profile-menu-wrap"><button className="profile-chip" onClick={() => setProfileMenuOpen(!profileMenuOpen)} aria-expanded={profileMenuOpen}><div className="avatar avatar-small"><img src={profile.fotoProfilData || profile.photoURL || profile.fotoProfil || "/assets/teacher-avatar.svg"} alt="" /></div><span><b>{teacherName}</b><small>{teacherRole}</small></span><ChevronDown size={14} /></button>
        {profileMenuOpen && <div className="profile-menu"><button onClick={() => { setProfileEditOpen(true); setProfileMenuOpen(false); }}><Pencil size={14} /> Edit Profil</button><button onClick={() => { setProfileMenuOpen(false); setLogoutConfirmOpen(true); }}><LogOut size={14} /> Keluar</button></div>}
      </div>
    </div>
  </header>;

  return <div className={`app-shell ${sidebarMinimized ? "sidebar-minimized" : ""}`}>
    {sidebarOpen && <button className="sidebar-scrim" type="button" onClick={() => setSidebarOpen(false)} aria-label="Tutup menu" />}
    <aside id="app-sidebar" className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`} aria-label="Navigasi utama">
      <div className="sidebar-brand"><img src={schoolIdentity.logoData || "/assets/school-crest.svg"} alt="" /><b>{(schoolIdentity.namaSekolah || SCHOOL).toUpperCase()}</b><button className="mobile-close icon-btn" type="button" onClick={() => setSidebarOpen(false)} aria-label="Tutup menu"><X size={18} /></button></div>
      <nav className="side-nav">{NAV_ITEMS.map(([key, name, Icon]) => {
        const selected = tab === key || (key === "siswa" && tab === "tahun");
        if (key === "buku") {
          return <div className="buku-nav-row" key={key}>
            <button type="button" className={`nav-link ${selected ? "active" : ""}`} aria-label={name} aria-current={selected ? "page" : undefined} onClick={() => { setTab(key); setSidebarOpen(false); }}><Icon size={17} strokeWidth={1.8} aria-hidden="true" /><span>{name}</span></button>
            <button className="sidebar-collapse-toggle icon-btn" type="button" onClick={() => setSidebarMinimized((minimized) => !minimized)} aria-label={sidebarMinimized ? "Perbesar sidebar" : "Perkecil sidebar"} title={sidebarMinimized ? "Perbesar sidebar" : "Perkecil sidebar"} aria-pressed={sidebarMinimized}>{sidebarMinimized ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}</button>
          </div>;
        }
        return <button key={key} type="button" className={`nav-link ${selected ? "active" : ""}`} aria-label={name} aria-current={selected ? "page" : undefined} onClick={() => { setTab(key); setSidebarOpen(false); }}><Icon size={17} strokeWidth={1.8} aria-hidden="true" /><span>{name}</span>{key === "dashboard" && selected && <i />}</button>;
      })}</nav>
    </aside>
    <main className="main-panel">{header}<div className="page-content"><div className="module-transition" key={tab}>
      {isDemoMode && <div className="demo-notice" role="status"><Info size={16} /><span>Mode pratinjau: data contoh tidak dikirim ke Firestore. Tambahkan siswa atau alumni, atau impor siswa untuk mulai memakai data nyata.</span></div>}
      {loadError && <div className="inline-error">{loadError}<button onClick={() => setDataSyncAttempt((attempt) => attempt + 1)}>Coba lagi</button></div>}
      {schoolIdentityLoadError && <div className="inline-error">Identitas sekolah: {schoolIdentityLoadError}<button onClick={() => setSchoolIdentitySyncAttempt((attempt) => attempt + 1)}>Coba lagi</button></div>}
      {subjectLoadError && <div className="inline-error">Mata pelajaran: {subjectLoadError}<button onClick={() => setSubjectSyncAttempt((attempt) => attempt + 1)}>Coba lagi</button></div>}
      {tab === "dashboard" && <Dashboard data={{ ...activeDisplayData, siswa: yearStudents }} subjects={subjectRecords} yearStudents={yearStudents} academicYears={academicYears} year={year} classCount={yearClasses.length || new Set(yearStudents.map((item) => item.kelas).filter(Boolean)).size} student={yearStudents.find((item) => item.id === selectedId) || yearStudents[0] || null} teacherName={teacherName} schoolIdentity={schoolIdentity} setSelectedId={setSelectedId} onStudent={() => setTab("siswa")} onGrade={(dashboardStudent) => openGrade(null, dashboardStudent)} onPhoto={openPhoto} onPhotoPreview={(photo) => setModal({ type: "photo-preview", photo })} onTab={setTab} onDelete={openDelete} isAdmin={isAdmin} />}
      {tab === "siswa" && <StudentsPage students={yearStudents} transferRecords={transferredStudents} exitedRecords={exitedStudents} photos={yearPhotos} classes={classes} year={year} canMoveClass={year === activeYear} busy={busy} onPreviewImport={previewStudentImport} onImport={importStudents} onAcademicYears={() => setTab("tahun")} onClasses={openClasses} onTransferArchive={openTransferred} onExitArchive={openExited} onAdd={() => openStudent()} onPreview={previewStudent} onEdit={openStudent} onDelete={(record) => openDelete("siswa", record, record.nama)} onDeleteTransfer={(record) => openDelete("siswa", record, record.nama)} onReactivateTransfer={(record) => setModal({ type: "confirm-reactivate-transfer", record })} onDeleteMany={removeStudents} onMoveClass={moveStudentsToClass} onTransfer={() => openTransferred()} onExit={() => openExited()} onReactivateExit={(record) => setModal({ type: "confirm-reactivate-exit", record })} onDeleteExit={(record) => openDelete("siswa", record, record.nama)} onGraduate={openGraduateStudent} isAdmin={isAdmin} />}
      {tab === "alumni" && <AlumniPage alumni={displayData.alumni} busy={busy} isAdmin={isAdmin} onAdd={() => setModal({ type: "alumni", record: null })} onEdit={(record) => setModal({ type: "alumni", record })} onPreview={previewAlumni} onReactivate={(record) => setModal({ type: "confirm-reactivate-alumni", record })} onDelete={(record) => openDelete("alumni", record, record.nama)} onDeleteMany={(ids) => removeRecords("alumni", ids, "alumni")} />}
      {tab === "tahun" && <AcademicYearsPage years={availableYears} registeredYears={academicYears} activeYear={activeYear} onAdd={openAcademicYear} onEdit={(record) => setModal({ type: "academic-year", record })} onDelete={(record) => setModal({ type: "delete-academic-year", record })} onBack={() => setTab("siswa")} isAdmin={isAdmin} busy={busy} />}
      {tab === "classes" && <ClassesModal classes={classes} gradeLevels={getClassGradeLevels(schoolIdentity.jenjangPendidikan)} isAdmin={isAdmin} busy={busy} year={activeYear} onLoadUsers={loadManagedUsers} onClose={() => setTab("siswa")} onSave={saveClass} onDelete={deleteClass} pageMode />}
      {tab === "transferred" && <TransferManagementPage students={activeStudents} records={transferredStudents} busy={busy} isAdmin={isAdmin} onSave={saveStudentTransfer} onBack={() => setTab("siswa")} onReactivate={reactivateTransferredStudent} onDelete={(record) => openDelete("siswa", record, record.nama)} />}
      {tab === "exited" && <ExitManagementPage students={activeStudents} records={exitedStudents} busy={busy} isAdmin={isAdmin} onSave={saveStudentExit} onBack={() => setTab("siswa")} onReactivate={reactivateExitedStudent} onDelete={(record) => openDelete("siswa", record, record.nama)} />}
      {tab === "absensi" && <AttendancePage students={displayData.siswa} records={displayData.absensi} year={year} academicYears={academicYears} canAdd={year === activeYear} busy={busy} onAdd={() => openAttendance()} onPreview={previewAttendance} onEdit={openAttendance} onDelete={(record) => openDelete("absensi", record, `absensi ${record.siswa || "siswa"} tanggal ${record.tanggal || "—"}`)} onDeleteMany={(ids) => removeRecords("absensi", ids, "catatan absensi")} isAdmin={isAdmin} />}
      {tab === "buku" && <BookPage students={yearStudents} selected={yearStudents.find((item) => item.id === selectedId) || yearStudents[0] || null} setSelectedId={setSelectedId} grades={yearGrades} photos={yearPhotos} classes={yearClasses} homeroomUsers={homeroomUsers} year={year} schoolIdentity={schoolIdentity} onEdit={openStudent} />}
      {tab === "nilai" && <GradesPage students={displayData.siswa} grades={yearGrades} year={year} busy={busy} onAdd={() => openGrade()} onSubjects={openSubjects} onPreview={previewGrade} onEdit={openGrade} onDelete={(record) => openDelete("nilai", record, `${record.mata_pelajaran} · ${resolveStudentForRecord(record, displayData.siswa)?.nama || record.siswa || "siswa"}`)} onDeleteMany={removeGrades} isAdmin={isAdmin} />}
      {tab === "subjects" && <SubjectsModal subjects={subjectRecords} gradeLevels={getClassGradeLevels(schoolIdentity.jenjangPendidikan)} busy={busy} loading={subjectsLoading} loadError={subjectLoadError} isAdmin={isAdmin} onRetry={() => setSubjectSyncAttempt((attempt) => attempt + 1)} onClose={() => setTab("nilai")} onSave={saveSubject} onDelete={deleteSubject} pageMode />}
      {tab === "foto" && <PhotosPage students={displayData.siswa} alumni={displayData.alumni} photos={yearPhotos} year={year} busy={busy} onManageStudents={() => setTab("siswa")} onDelete={(record) => openDelete("foto", record, `foto ${resolveStudentForRecord(record, displayData.siswa)?.nama || record.siswa || "siswa"}`)} onDeleteMany={(ids) => removeRecords("foto", ids, "foto")} onPhotoPreview={(photo) => setModal({ type: "photo-preview", photo })} isAdmin={isAdmin} />}
      {tab === "laporan" && <ReportsPage
        students={reportStudents}
        allStudents={displayData.siswa}
        subjects={yearSubjectNames}
        grades={yearGrades}
        attendance={yearAttendance}
        events={data.riwayat_siswa.filter((event) => event.tahunPelajaran === year)}
        year={year}
        isAdmin={isAdmin}
        onDeleteMovements={removeMovementRecords}
        onExportError={(error) => toastMessage(`Ekspor Excel gagal: ${getError(error)}`)}
      />}
      {tab === "pengaturan" && <SettingsPage
        isAdmin={isAdmin}
        classes={classes}
        year={activeYear}
        activeTab={settingsTab}
        onChangeTab={setSettingsTab}
        schoolIdentity={schoolIdentity}
        identityLoading={schoolIdentityLoading}
        busy={busy}
        onSaveSchool={saveSchoolIdentity}
        onLoadUsers={loadManagedUsers}
        onSaveUser={saveManagedUser}
        onDeleteUser={moveUserToTrash}
        onLoadTrash={loadTrashItems}
        onRestoreTrash={restoreTrashItem}
        onPermanentlyDeleteTrash={permanentlyDeleteTrashItem}
        onPermanentlyDeleteTrashItems={permanentlyDeleteTrashItems}
        onLoadActivity={loadActivityLogs}
        onClearActivity={clearActivityLogs}
        onResetPassword={resetManagedUserPassword}
        onExportBackup={exportBackupData}
        onRestoreBackupDocuments={restoreBackupDocuments}
        onRestoreBackupPhoto={restoreBackupPhoto}
        onBackupComplete={notifyBackupComplete}
        onRestoreComplete={notifyRestoreComplete}
      />}
    </div></div></main>
    <Toast message={toast} />
    {profileEditOpen && <ProfileEditModal profile={profile} email={user.email || ""} busy={busy} onClose={() => setProfileEditOpen(false)} onSave={saveOwnProfile} />}
    {logoutConfirmOpen && <ConfirmModal title="Keluar dari akun?" text="Anda yakin ingin keluar? Anda dapat masuk kembali dengan akun ini kapan saja." onCancel={() => setLogoutConfirmOpen(false)} onConfirm={logout} busy={logoutBusy} confirmLabel="Keluar" />}
    {modal?.type === "student" && <StudentModal record={modal.record} photos={modal.record ? getStudentPhotoRecords(modal.record, yearPhotos, displayData.siswa) : []} year={year} classes={classes} isAdmin={isAdmin} focusPhoto={modal.focusPhoto} busy={busy} onClose={() => setModal(null)} onSave={(values, photos, removedPhotoIds, replacementPhotos) => saveRecord("siswa", modal.record?.id, values, photos, removedPhotoIds, replacementPhotos)} />}
    {modal?.type === "photo-preview" && <PhotoPreviewModal photo={modal.photo} onClose={() => setModal(null)} />}
    {modal?.type === "student-preview" && <StudentPreviewModal title={modal.alumniPreview ? "Pratinjau data alumni" : "Pratinjau data siswa"} record={modal.record} photos={getStudentPhotoRecords(modal.record, displayData.foto, displayData.siswa)} grades={displayData.nilai} students={displayData.siswa} classes={yearClasses} homeroomUsers={homeroomUsers} events={data.riwayat_siswa.filter((item) => item.studentId === (modal.record.sourceStudentId || modal.record.id)).sort((left, right) => Number(right.createdAt?.seconds || 0) - Number(left.createdAt?.seconds || 0))} year={year} schoolIdentity={schoolIdentity} onClose={() => setModal(null)} />}
    {modal?.type === "alumni" && <AlumniModal key={modal.record?.id || "new-alumni"} record={modal.record} busy={busy} onClose={() => setModal(null)} onSave={(values) => saveRecord("alumni", modal.record?.id, values)} />}
    {modal?.type === "graduate" && <GraduateStudentModal student={modal.record} year={activeYear} busy={busy} onClose={() => setModal(null)} onSave={() => graduateStudent(modal.record)} />}
    {modal?.type === "transfer" && <TransferStudentModal student={modal.record} busy={busy} onClose={() => setModal(null)} onSave={(values) => saveStudentTransfer(modal.record, values)} />}
    {modal?.type === "student-exit" && <StudentExitModal student={modal.record} busy={busy} onClose={() => setModal(null)} onSave={(values) => saveStudentExit(modal.record, values)} />}
    {modal?.type === "classes" && <ClassesModal classes={classes} gradeLevels={getClassGradeLevels(schoolIdentity.jenjangPendidikan)} isAdmin={isAdmin} busy={busy} year={activeYear} onLoadUsers={loadManagedUsers} onClose={() => setModal(null)} onSave={saveClass} onDelete={deleteClass} />}
    {modal?.type === "academic-year" && <AcademicYearModal key={modal.record?.id || "new"} record={modal.record} years={academicYears} activeYear={activeYear} busy={busy} onClose={() => setModal(null)} onSave={(values, options) => modal.record ? updateAcademicYear(modal.record, values) : addAcademicYear(values, options)} />}
    {modal?.type === "attendance" && <AttendanceModal record={modal.record} students={displayData.siswa} classes={yearClasses} busy={busy} onClose={() => setModal(null)} onSave={(values) => saveRecord("absensi", modal.record?.id, values)} onBulkSave={saveAttendanceBulk} />}
    {modal?.type === "attendance-preview" && <AttendancePreviewModal record={modal.record} students={displayData.siswa} onClose={() => setModal(null)} />}
    {modal?.type === "grade" && <GradeModal record={modal.record} presetStudent={modal.presetStudent} students={displayData.siswa} subjects={subjectRecords} classes={yearClasses} year={year} busy={busy} onClose={() => setModal(null)} onSave={(values) => saveRecord("nilai", modal.record?.id, values)} onBulkSave={saveSemester} />}
    {modal?.type === "grade-preview" && <GradePreviewModal record={modal.record} students={displayData.siswa} onClose={() => setModal(null)} />}
    {modal?.type === "semester" && <SemesterModal student={modal.student} subjects={subjectsForStudent(modal.student)} semester={modal.semester} rows={modal.rows} busy={busy} onClose={() => setModal(null)} onSave={saveSemester} />}
    {modal?.type === "semester-view" && <SemesterViewModal student={modal.student} subjects={subjectsForStudent(modal.student)} semester={modal.semester} rows={modal.rows} onClose={() => setModal(null)} />}
    {modal?.type === "confirm" && <ConfirmModal title="Pindahkan ke kotak sampah?" text={`Data ${modal.label} akan dipindahkan ke kotak sampah dan masih dapat dipulihkan.`} onCancel={() => setModal(null)} onConfirm={() => removeRecord(modal.name, modal.record)} busy={busy} confirmLabel="Pindahkan" />}
    {modal?.type === "confirm-reactivate-transfer" && <ConfirmModal title="Aktifkan kembali siswa?" text={`Siswa ${modal.record.nama} akan dipindahkan kembali ke daftar siswa aktif. Lanjutkan?`} onCancel={() => setModal(null)} onConfirm={() => reactivateTransferredStudent(modal.record)} busy={busy} confirmLabel="Aktifkan Kembali" confirmClass="button-primary" />}
    {modal?.type === "confirm-reactivate-exit" && <ConfirmModal title="Aktifkan kembali siswa keluar?" text={`Siswa ${modal.record.nama} akan kembali ke daftar siswa aktif. Lanjutkan?`} onCancel={() => setModal(null)} onConfirm={() => reactivateExitedStudent(modal.record)} busy={busy} confirmLabel="Aktifkan Kembali" confirmClass="button-primary" />}
    {modal?.type === "confirm-reactivate-alumni" && <ConfirmModal title="Aktifkan kembali alumni?" text={`Data ${modal.record.nama} akan dipindahkan dari Data Alumni ke daftar Data Siswa dengan kelas terakhirnya. Lanjutkan?`} onCancel={() => setModal(null)} onConfirm={() => reactivateAlumni(modal.record)} busy={busy} confirmLabel="Aktifkan Kembali" confirmClass="button-primary" />}
    {modal?.type === "delete-academic-year" && <ConfirmModal title={`Hapus tahun pelajaran ${modal.record.tahun}?`} text="Tahun aktif tidak dapat dihapus. Tahun yang masih memiliki nilai, foto, absensi, atau riwayat penempatan akan ditolak; kelas untuk tahun kosong ini juga akan dihapus." onCancel={() => setModal(null)} onConfirm={() => deleteAcademicYear(modal.record)} busy={busy} confirmLabel="Hapus Tahun" />}
    {modal?.type === "confirm-semester" && <ConfirmModal title="Pindahkan nilai ke kotak sampah?" text={`Semua nilai ${modal.semester} untuk ${activeStudent?.nama} dapat dipulihkan dari kotak sampah.`} onCancel={() => setModal(null)} onConfirm={() => removeSemester(modal.rows)} busy={busy} confirmLabel="Pindahkan" />}
  </div>;
}

function Dashboard({ data, subjects, yearStudents, academicYears, year, classCount, student, teacherName, schoolIdentity, setSelectedId, onStudent, onGrade, onPhoto, onPhotoPreview, onTab, isAdmin }) {
  const [activeDonutIndex, setActiveDonutIndex] = useState(-1);
  const [profileSlideIndex, setProfileSlideIndex] = useState(() => {
    const selectedIndex = data.siswa.findIndex((item) => item.id === student?.id);
    return selectedIndex >= 0 ? selectedIndex : 0;
  });
  useEffect(() => {
    const selectedIndex = data.siswa.findIndex((item) => item.id === student?.id);
    if (selectedIndex >= 0) setProfileSlideIndex(selectedIndex);
  }, [student?.id]);
  useEffect(() => {
    if (data.siswa.length < 2) return undefined;
    const timer = window.setInterval(() => {
      setProfileSlideIndex((index) => (index + 1) % data.siswa.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [data.siswa.length]);
  const grades = filterByYear(data.nilai, year);
  const subjectNames = [...new Set([
    ...subjects.map((subject) => subject.nama),
    ...grades.map((record) => String(record.mata_pelajaran || "").trim()),
  ].filter(Boolean))];
  const subjectLabels = new Map(subjects.map((subject) => [
    subject.nama,
    getDashboardSubjectLabel(subject.nama, subject.kode),
  ]));
  const subjectDisplayName = (name) => subjectLabels.get(name) || getDashboardSubjectLabel(name);
  const subjectColor = (name) => COLORS[Math.max(0, subjectNames.indexOf(name)) % COLORS.length];
  const photos = filterByYear(data.foto, year);
  const resolveStudent = createStudentResolver(data.siswa);
  const profileStudent = data.siswa[profileSlideIndex % Math.max(data.siswa.length, 1)] || student || null;
  const terms = ["Semester 1", "Semester 2"];
  const completeCount = data.siswa.filter(isStudentComplete).length;
  const fullData = data.siswa.length ? Math.round(completeCount / data.siswa.length * 100) : 0;
  const photoStudentCount = new Set(photos.map((item) => resolveStudentForRecord(item, data.siswa)?.id).filter(Boolean)).size;
  const photoRate = data.siswa.length ? Math.min(100, Math.round(photoStudentCount / data.siswa.length * 100)) : 0;
  const selectedGrades = grades.filter((item) => resolveStudent(item)?.id === profileStudent?.id);
  const subjectAverages = subjectNames.map((subject) => {
    const scores = selectedGrades.filter((item) => item.mata_pelajaran === subject).map((item) => item.nilai);
    return { subject, scores, value: average(scores) };
  }).filter((item) => item.scores.length > 0);
  const overall = average(subjectAverages.map((item) => item.value));
  const studentPhotos = photos.filter((item) => recordBelongsToStudent(item, profileStudent, data.siswa));
  const semesterPhotos = terms.map((term) => ({
    term,
    photo: studentPhotos.find((photo) => photo.semester?.startsWith(term)) || null,
  }));
  const gradeCoverage = buildGradeCoverageSummary(yearStudents, grades, subjectNames, terms);
  const today = new Date();
  const todayDate = toLocalIsoDate(today);
  const attendanceToday = buildDailyAttendanceSummary(data.absensi, todayDate, data.siswa);
  const yearEvents = data.riwayat_siswa.filter((event) => event.tahunPelajaran === year);
  const yearConfig = academicYears.find((item) => item.tahun === year);
  const isCreatedInSelectedYear = (createdAt) => {
    const date = toLocalIsoDate(createdAt);
    if (!date) return false;
    if (yearConfig && isValidAcademicYearRange(yearConfig.tanggalMulai, yearConfig.tanggalAkhir)) {
      return date >= yearConfig.tanggalMulai && date <= yearConfig.tanggalAkhir;
    }
    const [startYear, endYear] = year.split("/").map(Number);
    const createdYear = Number(date.slice(0, 4));
    const createdMonth = Number(date.slice(5, 7));
    return createdMonth >= 7 ? createdYear === startYear : createdYear === endYear;
  };
  const graduatedStudentIds = new Set(yearEvents
    .filter((event) => event.jenis === "Lulus")
    .map((event) => event.studentId)
    .filter(Boolean));
  const unloggedGraduates = data.alumni.filter((alumni) => alumni.tahunLulus === year
    && alumni.sourceStudentId && !graduatedStudentIds.has(alumni.sourceStudentId));
  const movementRows = [
    { label: "Baru dicatat", count: yearStudents.filter((item) => isCreatedInSelectedYear(item.createdAt)).length },
    { label: "Pindah", count: yearEvents.filter((event) => event.jenis === "Pindah").length },
    { label: "Keluar", count: yearEvents.filter((event) => event.jenis === "Keluar").length },
    { label: "Lulus", count: yearEvents.filter((event) => event.jenis === "Lulus").length + unloggedGraduates.length },
    { label: "Naik kelas", count: yearEvents.filter((event) => event.jenis === "Naik Kelas").length },
    { label: "Aktif kembali", count: yearEvents.filter((event) => event.jenis === "Aktif Kembali").length },
    { label: "Perubahan kelas", count: yearEvents.filter((event) => event.jenis === "Perubahan Kelas").length },
  ];
  const semesterData = terms.map((semester) => {
    const records = selectedGrades.filter((item) => item.semester?.startsWith(semester));
    const scores = subjectNames.map((subject) => {
      const subjectScores = records.filter((item) => item.mata_pelajaran === subject).map((item) => item.nilai);
      return subjectScores.length ? average(subjectScores) : undefined;
    });
    const availableScores = scores.filter((score) => score !== undefined);
    const calculated = availableScores.length ? average(availableScores) : undefined;
    return { semester, records, scores, average: calculated };
  });
  const subjectHeadingMetrics = subjectNames.map((subject) => {
    const label = subjectDisplayName(subject);
    const width = Math.min(180, Math.max(66, Math.ceil(label.length * 6.4 + 16)));
    const fontSize = Math.max(8, Math.min(11, (width - 12) / Math.max(label.length * .56, 1)));
    return { subject, label, width, fontSize };
  });
  const semesterTableMinWidth = 86 + 88 + subjectHeadingMetrics.reduce((total, item) => total + item.width, 0);
  const chartSubjects = subjectNames.map((subject) => ({
    subject,
    first: semesterSubjectAverage(selectedGrades, subject, "Semester 1"),
    second: semesterSubjectAverage(selectedGrades, subject, "Semester 2"),
  }));
  const [chartRange, setChartRange] = useState("2 Semester Terakhir");
  const greetingName = teacherName === "Lita, S.Pd." ? "Ibu Lita" : teacherName.split(",")[0];
  const doughnutData = {
    labels: subjectAverages.map((item) => subjectDisplayName(item.subject)),
    datasets: [{
      data: subjectAverages.map((item) => item.value),
      backgroundColor: subjectAverages.map((item) => subjectColor(item.subject)),
      borderWidth: 0,
      hoverOffset: 3,
    }],
  };
  const semesterOneDataset = {
    label: "Semester 1",
    data: chartSubjects.map((item) => item.first),
    backgroundColor: "#2c7be5",
    borderRadius: 4,
    maxBarThickness: 18,
    barPercentage: .76,
    categoryPercentage: .68,
  };
  const semesterTwoDataset = {
    label: "Semester 2",
    data: chartSubjects.map((item) => item.second),
    backgroundColor: "#36b96d",
    borderRadius: 4,
    maxBarThickness: 18,
    barPercentage: .76,
    categoryPercentage: .68,
  };
  const barData = {
    labels: subjectNames.map((subject) => subjectDisplayName(subject).replace("Bahasa ", "B. ")),
    datasets: chartRange === "Semester 1" ? [semesterOneDataset] : chartRange === "Semester 2" ? [semesterTwoDataset] : [semesterOneDataset, semesterTwoDataset],
  };
  const doughnutOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "70%",
    plugins: {
      legend: { display: false },
      datalabels: { display: false },
      tooltip: { enabled: false },
    },
    onHover: (_, activeElements) => {
      const index = activeElements[0]?.index ?? -1;
      setActiveDonutIndex((current) => current === index ? current : index);
    },
    onClick: (_, activeElements) => {
      const index = activeElements[0]?.index;
      if (index !== undefined) setActiveDonutIndex(index);
    },
  };
  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 14, right: 3, left: 0, bottom: 0 } },
    plugins: {
      legend: { display: false },
      tooltip: { enabled: true },
      datalabels: {
        anchor: "end",
        align: "top",
        clamp: true,
        color: "#15294b",
        font: { family: "DM Sans", size: 12, weight: "700" },
        formatter: (value) => value === null || value === undefined ? "" : formatNumber(value),
      },
    },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { color: "#33435c", font: { family: "DM Sans", size: 12 }, maxRotation: 0, minRotation: 0 } },
      y: { min: 0, max: 100, ticks: { stepSize: 25, color: "#6d7b91", padding: 3, font: { family: "DM Sans", size: 12 } }, grid: { color: "#e8edf4" }, border: { display: false } },
    },
  };
  return <>
    <section className="welcome-banner"><div className="welcome-copy"><h2>{schoolIdentity.dashboardWelcomeTitle || DEFAULT_SCHOOL_IDENTITY.dashboardWelcomeTitle}, {greetingName}!</h2>{Boolean(schoolIdentity.dashboardWelcomeMessage && schoolIdentity.dashboardWelcomeMessage !== "Kelola data buku induk siswa dengan mudah dan lengkap.") && <p>{schoolIdentity.dashboardWelcomeMessage}</p>}</div><img className="banner-scene" src={schoolIdentity.dashboardWelcomeImage || "/assets/school-banner.svg"} alt="Banner selamat datang sekolah" /></section>
    <section className="kpi-grid">
      <Kpi icon={Users} label="Total Siswa" value={data.siswa.length} hint="Siswa terdaftar" tone="blue" />
      <Kpi icon={CheckCircle2} label="Data Lengkap" value={`${fullData}%`} hint={`${completeCount} profil lengkap`} tone="green" />
      <Kpi icon={Album} label="Foto Terupload" value={`${photoRate}%`} hint={`${photoStudentCount} siswa memiliki foto`} tone="orange" />
      <Kpi icon={BarChart3} label="Kelas" value={classCount} hint="Kelas terdaftar" tone="purple" />
    </section>
    <section className="dashboard-middle">
      <article className="panel profile-panel">
        <PanelHeading icon={UserRound} title="Profil Siswa" trailing={<button className="text-link" onClick={() => { if (profileStudent) setSelectedId(profileStudent.id); onTab("buku"); }}>Lihat Detail <ArrowRight size={13} /></button>} />
        {profileStudent ? <div className="profile-summary dashboard-carousel-slide" key={profileStudent.id}><PhotoImage photo={studentPhotos.find((photo) => photo.storagePath || photo.url) || { url: profileStudent.fotoProfil }} className="student-portrait" alt={`Foto ${profileStudent.nama}`} fallback={<div className="student-portrait portrait-placeholder" aria-label="Foto siswa belum tersedia"><UserRound size={30} /></div>} /><div className="profile-info"><h3>{profileStudent.nama}</h3><Detail label="NIS" value={profileStudent.nis} /><Detail label="Kelas" value={profileStudent.kelas} /><Detail label="Jenis Kelamin" value={profileStudent.jenis_kelamin} /><Detail label="Tempat Lahir" value={profileStudent.tempat_lahir} /><Detail label="Tanggal Lahir" value={formatDateId(profileStudent.tanggal_lahir, { month: "long" })} /></div></div> : <EmptyState text="Tambahkan siswa untuk melihat profil." action="+ Tambah Siswa" onClick={onStudent} />}
      </article>
      <article className="panel grade-summary-panel">
        <PanelHeading icon={BarChart3} title="Rekap Nilai Rata-Rata" />
        <div className="dashboard-fade-content" key={profileStudent?.id || "empty"}>
        {subjectAverages.length ? <>
          <div className="donut-wrap"><div className="donut"><Doughnut data={doughnutData} options={doughnutOptions} /><div className="donut-hole"><b>{formatScore(overall)}</b><span className="excellent-label">Rata-rata nilai</span></div></div><div className="legend-list">{subjectAverages.map((item) => <div className="legend-row" key={item.subject}><i style={{ background: subjectColor(item.subject) }} /><span title={item.subject}>{subjectDisplayName(item.subject)}</span><b>{formatScore(item.value)}</b></div>)}</div></div>
          <div className="donut-tooltip" role="status" aria-live="polite">{subjectAverages[activeDonutIndex] ? `${subjectDisplayName(subjectAverages[activeDonutIndex].subject)}: ${formatScore(subjectAverages[activeDonutIndex].value)}` : "Arahkan atau sentuh bagian grafik untuk melihat nilai mata pelajaran."}</div>
        </> : <EmptyState text="Nilai untuk tahun pelajaran ini belum tersedia." action="+ Input Nilai" onClick={() => onGrade(profileStudent)} />}
        </div>
      </article>
      <article className="panel photo-panel">
        <PanelHeading icon={Album} title="Foto Semester" trailing={<button className="text-link compact-link" onClick={() => onTab("foto")}>Lihat Semua <ArrowRight size={12} /></button>} />
        {profileStudent ? <div className="semester-photos photo-carousel">
          <div className="dashboard-photo-slide dashboard-carousel-slide" key={profileStudent.id}>
            <div className="dashboard-photo-student-label"><b>{profileStudent.nama}</b><span>{profileStudent.kelas || "Kelas belum ditentukan"}</span></div>
            <div className="dashboard-semester-pair">{semesterPhotos.map(({ term, photo }) => <div className="semester-photo" key={term}>
              <div className="semester-label"><b>{term}</b></div>
              {photo
                ? <button type="button" className="dashboard-photo-preview-button" onClick={() => onPhotoPreview(photo)}><PhotoImage photo={photo} alt={`${term} ${profileStudent.nama}`} /></button>
                : <div className="photo-placeholder" role="img" aria-label={`${term} belum diunggah`} />}
              <div className="semester-caption">{photo && <button type="button" onClick={() => onPhotoPreview(photo)}>Lihat Foto</button>}<button onClick={() => onPhoto(term, profileStudent.id)}>Kelola</button></div>
            </div>)}</div>
          </div>
        </div> : <EmptyState text="Belum ada foto semester yang dapat ditampilkan." />}
      </article>
    </section>
    <section className="dashboard-lower">
      <article className="panel semester-table-panel">
        <PanelHeading icon={ClipboardList} title="Data Nilai per Semester" trailing={<button className="text-link" onClick={() => onTab("nilai")}>Kelola Nilai <ArrowRight size={13} /></button>} />
        <div className="dashboard-fade-content" key={profileStudent?.id || "empty"}><div className="table-scroll semester-data-scroll" role="region" aria-label="Tabel nilai per semester" tabIndex="0"><table className="data-table semester-data-table" style={{ minWidth: `${semesterTableMinWidth}px` }}><thead><tr><th style={{ width: 86 }}>Semester</th>{subjectHeadingMetrics.map(({ subject, label, width, fontSize }) => <th className="subject-heading" key={subject} title={subject} aria-label={subject} style={{ width }}><span className="subject-heading-label" style={{ fontSize: `${fontSize.toFixed(1)}px` }}>{label}</span></th>)}<th style={{ width: 88 }}>Rata-Rata</th></tr></thead><tbody>{semesterData.map((item) => <tr key={item.semester}><td className="term-cell">{item.semester}</td>{item.scores.map((score, index) => <td key={subjectNames[index]}>{score === undefined ? "—" : formatScore(score)}</td>)}<td><span className="score-pill">{item.average === undefined ? "—" : formatScore(item.average)}</span></td></tr>)}</tbody></table></div></div>
      </article>
      <article className="panel performance-panel">
        <PanelHeading icon={BarChart3} title="Grafik Prestasi" trailing={<CustomSelect className="small-select chart-range-select" value={chartRange} onChange={(event) => setChartRange(event.target.value)} ariaLabel="Filter semester" options={["2 Semester Terakhir", "Semester 1", "Semester 2"]} />} />
        <div className="dashboard-fade-content" key={profileStudent?.id || "empty"}>{chartSubjects.some((item) => item.first !== null || item.second !== null) ? <div className="chart-area"><div className="chart-canvas"><Bar data={barData} options={barOptions} /></div><div className="chart-legend">{chartRange !== "Semester 2" && <span><i className="legend-blue" /> Semester 1</span>}{chartRange !== "Semester 1" && <span><i className="legend-green" /> Semester 2</span>}</div></div> : <EmptyState text="Grafik akan tampil setelah nilai dimasukkan." action="+ Input Nilai" onClick={() => onGrade(profileStudent)} />}</div>
      </article>
    </section>
    <section className="dashboard-insights">
      <article className="panel dashboard-insight-panel">
        <PanelHeading icon={CalendarDays} title="Absensi Hari Ini" subtitle={formatDateId(todayDate, { month: "long" })} trailing={<button className="text-link" onClick={() => onTab("absensi")}>Buka Absensi <ArrowRight size={12} /></button>} />
        <div className="dashboard-attendance-statuses">{["Hadir", "Izin", "Sakit", "Alpa"].map((status) => <div className={`dashboard-attendance-status ${status.toLocaleLowerCase("id-ID")}`} key={status}><span>{status}</span><b>{attendanceToday.counts[status]}</b></div>)}</div>
        {attendanceToday.counts["Belum ditentukan"] > 0 && <p className="dashboard-insight-note">{attendanceToday.counts["Belum ditentukan"]} catatan memiliki status yang belum dikenali.</p>}
        <div className="dashboard-insight-section-label">Ringkasan per kelas</div>
        {attendanceToday.total
          ? attendanceToday.classes.slice(0, 3).map((item) => <div className="dashboard-attendance-class" key={item.kelas}><b>{item.kelas}</b><span>Hadir {item.counts.Hadir} · Izin {item.counts.Izin} · Sakit {item.counts.Sakit} · Alpa {item.counts.Alpa}</span></div>)
          : <p className="dashboard-insight-empty">Belum ada absensi tercatat hari ini.</p>}
      </article>
      <article className="panel dashboard-insight-panel">
        <PanelHeading icon={ClipboardList} title="Kelengkapan Nilai" subtitle={`Tahun Pelajaran ${year}`} trailing={<button className="text-link" onClick={() => onTab("nilai")}>Kelola Nilai <ArrowRight size={12} /></button>} />
        {yearStudents.length && subjectNames.length ? <div className="dashboard-coverage-groups">
          <div>
            <div className="dashboard-insight-section-label">Per mata pelajaran</div>
            {gradeCoverage.subjects.map((item) => <DashboardCoverageRow key={item.subject} label={subjectDisplayName(item.subject)} title={item.subject} filled={item.filled} expected={item.expected} percentage={item.percentage} />)}
          </div>
          <div>
            <div className="dashboard-insight-section-label">Per kelas</div>
            {gradeCoverage.classes.map((item) => <DashboardCoverageRow key={item.kelas} label={item.kelas} filled={item.filled} expected={item.expected} percentage={item.percentage} />)}
          </div>
        </div> : <p className="dashboard-insight-empty">{yearStudents.length ? "Belum ada mata pelajaran terdaftar." : "Belum ada siswa pada tahun pelajaran ini."}</p>}
      </article>
      <article className="panel dashboard-insight-panel">
        <PanelHeading icon={ArrowLeftRight} title="Pergerakan Siswa" subtitle={`Tahun Pelajaran ${year}`} trailing={<button className="text-link" onClick={() => onTab("siswa")}>Data Siswa <ArrowRight size={12} /></button>} />
        <div className="dashboard-movement-list">{movementRows.map((item) => <div className="dashboard-movement-row" key={item.label}><span>{item.label}</span><b>{item.count}</b></div>)}</div>
      </article>
    </section>
  </>;
}

function DashboardCoverageRow({ label, title = label, filled, expected, percentage }) {
  return <div className="dashboard-coverage-row">
    <div><b title={title}>{label}</b><span>{filled}/{expected}</span></div>
    <div className="dashboard-progress" role="progressbar" aria-valuenow={percentage} aria-valuemin={0} aria-valuemax={100} aria-label={`Kelengkapan ${title} ${percentage}%`}><i style={{ width: `${percentage}%` }} /></div>
  </div>;
}

function Kpi({ icon: Icon, label, value, hint, tone }) {
  return <article className="kpi-card"><div className={`kpi-icon ${tone}`}><Icon size={20} /></div><Icon className="kpi-watermark" size={66} strokeWidth={1.4} /><div className="kpi-content"><span className="kpi-label">{label}</span><b className="kpi-value">{value}</b><span className={`kpi-hint ${tone === "purple" ? "neutral-hint" : ""}`}>{hint}</span></div></article>;
}
function PanelHeading({ title, subtitle, trailing, icon: Icon }) {
  return <div className="panel-heading"><div className="panel-title">{Icon && <Icon size={16} strokeWidth={2.2} />}<div><h3>{title}</h3>{subtitle && <span>{subtitle}</span>}</div></div>{trailing}</div>;
}
function Detail({ label, value }) {
  const empty = value === null || value === undefined || value === "";
  return <div className="detail-item"><span>{label}</span><b>{empty ? "—" : value}</b></div>;
}
function BookPrintField({ label, value }) {
  return <div className="book-print-field"><span>{label}</span><b>:</b><div>{value === null || value === undefined ? "" : value}</div></div>;
}
function EmptyState({ text, action, onClick }) {
  return <div className="empty-state"><div className="empty-icon"><Album size={19} /></div><span>{text}</span>{action && <button onClick={onClick}>{action}</button>}</div>;
}
function PageTitle({ title, action }) {
  return <div className="page-title-row"><div><h2>{title}</h2></div>{action}</div>;
}

const PAGE_SIZE = 50;

function usePaginatedItems(items, resetKey) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const startIndex = items.length ? (currentPage - 1) * PAGE_SIZE : 0;
  useEffect(() => setPage(1), [resetKey]);
  useEffect(() => {
    if (page !== currentPage) setPage(currentPage);
  }, [currentPage, page]);
  return {
    page: currentPage,
    pageCount,
    pageSize: PAGE_SIZE,
    startIndex,
    items: items.slice(startIndex, startIndex + PAGE_SIZE),
    setPage,
  };
}

function Pagination({ total, itemLabel, page, pageCount, pageSize, startIndex, onPageChange }) {
  const [pageInput, setPageInput] = useState(String(page));
  const pageInputId = useId();
  useEffect(() => setPageInput(String(page)), [page]);
  if (!total) return null;
  const requestedPage = Number(pageInput);
  const canGoToPage = Number.isInteger(requestedPage) && requestedPage >= 1
    && requestedPage <= pageCount && requestedPage !== page;
  const goToPage = (event) => {
    event.preventDefault();
    if (canGoToPage) onPageChange(requestedPage);
  };
  return <nav className="pagination-bar" aria-label={`Navigasi halaman ${itemLabel}`}>
    <span className="pagination-range">{startIndex + 1}–{Math.min(startIndex + pageSize, total)} dari {total} {itemLabel} · {pageSize} per halaman</span>
    <div className="pagination-controls">
      <button type="button" className="button button-quiet button-small" onClick={() => onPageChange(page - 1)} disabled={page <= 1}><ChevronLeft size={15} /> Sebelumnya</button>
      <button type="button" className="button button-quiet button-small" onClick={() => onPageChange(page + 1)} disabled={page >= pageCount}>Berikutnya <ChevronRight size={15} /></button>
    </div>
    <form className="pagination-jump" onSubmit={goToPage}>
      <label htmlFor={pageInputId}>Halaman</label>
      <input id={pageInputId} className="pagination-page-input" type="number" min="1" max={pageCount} value={pageInput} onChange={(event) => setPageInput(event.target.value)} />
      <span>dari {pageCount}</span>
      <button type="submit" className="button button-quiet button-small" disabled={!canGoToPage}>Ke</button>
    </form>
  </nav>;
}

function StudentsPage({ students, transferRecords, exitedRecords, photos, classes, year, canMoveClass, busy, onPreviewImport, onImport, onAcademicYears, onClasses, onTransferArchive, onExitArchive, onAdd, onPreview, onEdit, onDelete, onDeleteTransfer, onReactivateTransfer, onDeleteMany, onMoveClass, onTransfer, onExit, onReactivateExit, onDeleteExit, onGraduate, isAdmin }) {
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("Semua kelas");
  const [genderFilter, setGenderFilter] = useState("Semua jenis kelamin");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importPreviewRows, setImportPreviewRows] = useState(null);
  const [importError, setImportError] = useState("");
  const [templateError, setTemplateError] = useState("");
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  const [classMoveOpen, setClassMoveOpen] = useState(false);
  const [classMoveTarget, setClassMoveTarget] = useState("");
  const [transferArchiveOpen, setTransferArchiveOpen] = useState(false);
  const [transferSelectOpen, setTransferSelectOpen] = useState(false);
  const [exitArchiveOpen, setExitArchiveOpen] = useState(false);
  const [exitSelectOpen, setExitSelectOpen] = useState(false);
  useEffect(() => {
    setSelectedIds((current) => new Set([...current].filter((id) => students.some((student) => student.id === id))));
  }, [students]);
  useEffect(() => {
    setSelectedIds(new Set());
    setClassMoveOpen(false);
    setClassMoveTarget("");
  }, [year]);
  const classOptions = [...new Set(students.map((item) => item.kelas).filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const genderOptions = [...new Set(students.map((item) => item.jenis_kelamin).filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const importReconciliation = useMemo(() => importPreviewRows
    ? reconcileImportedStudentClasses(importPreviewRows, classes)
    : { students: [], missingClasses: [] }, [classes, importPreviewRows]);
  const activeFilters = Number(classFilter !== "Semua kelas") + Number(genderFilter !== "Semua jenis kelamin");
  const filtered = students.filter((item) => `${item.nama} ${item.nis} ${item.kelas}`.toLowerCase().includes(search.toLowerCase())
    && (classFilter === "Semua kelas" || item.kelas === classFilter)
    && (genderFilter === "Semua jenis kelamin" || item.jenis_kelamin === genderFilter))
    .sort(compareClassThenName);
  const pagination = usePaginatedItems(filtered, JSON.stringify([year, search, classFilter, genderFilter]));
  const photosByStudent = useMemo(() => {
    const resolveStudent = createStudentResolver(students);
    const byStudent = new Map();
    photos.forEach((photo) => {
      const owner = resolveStudent(photo);
      if (!owner) return;
      if (!byStudent.has(owner.id)) byStudent.set(owner.id, []);
      byStudent.get(owner.id).push(photo);
    });
    byStudent.forEach((records) => records.sort((left, right) =>
      String(right.tahunPelajaran || "").localeCompare(String(left.tahunPelajaran || ""))
      || String(right.semester || "").localeCompare(String(left.semester || ""))));
    return byStudent;
  }, [photos, students]);
  const allFilteredSelected = pagination.items.length > 0 && pagination.items.every((student) => selectedIds.has(student.id));
  const someFilteredSelected = pagination.items.some((student) => selectedIds.has(student.id));
  const toggleAllFiltered = (checked) => setSelectedIds((current) => {
    const next = new Set(current);
    pagination.items.forEach((student) => checked ? next.add(student.id) : next.delete(student.id));
    return next;
  });
  const confirmDeleteSelected = async () => {
    if (await onDeleteMany([...selectedIds])) {
      setSelectedIds(new Set());
      setDeleteSelectedOpen(false);
    }
  };
  const confirmClassMove = async (event) => {
    event.preventDefault();
    if (!classMoveTarget) return;
    if (await onMoveClass([...selectedIds], classMoveTarget)) {
      setSelectedIds(new Set());
      setClassMoveOpen(false);
      setClassMoveTarget("");
    }
  };
  const selectedSourceClasses = [...new Set(students
    .filter((student) => selectedIds.has(student.id))
    .map((student) => student.kelas)
    .filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const downloadTemplate = async () => {
    try {
      const { createStudentTemplateBuffer } = await import("./excel.js");
      downloadExcelBuffer("template-siswa.xlsx", await createStudentTemplateBuffer());
      setTemplateError("");
    } catch (error) {
      setTemplateError(getError(error));
    }
  };
  const submitImport = async (event) => {
    event.preventDefault();
    if (!importFile) return;
    setImportError("");
    if (!importPreviewRows) {
      try {
        setImportPreviewRows(await onPreviewImport(importFile));
      } catch (error) {
        setImportError(getError(error));
      }
      return;
    }
    if (importReconciliation.missingClasses.length) return;
    if (await onImport(importReconciliation.students)) {
      setImportOpen(false);
      setImportFile(null);
      setImportPreviewRows(null);
    }
  };
  const closeImport = () => {
    setImportOpen(false);
    setImportFile(null);
    setImportPreviewRows(null);
    setImportError("");
    setTemplateError("");
  };
  return <><PageTitle eyebrow="DATA MASTER" title="Data Siswa" description="Kelola identitas dan informasi dasar seluruh siswa." action={<div className="page-actions"><button className="button button-quiet" onClick={() => setImportOpen(true)}><Upload size={15} /> Import</button><button className="button button-quiet" onClick={onAcademicYears}><CalendarDays size={15} /> Tahun Pelajaran</button><button className="button button-quiet" onClick={onClasses}>Data Kelas</button><button className="button button-quiet" onClick={onTransferArchive}><ArrowLeftRight size={15} /> Siswa Pindah{transferRecords.length > 0 && <span className="filter-count">{transferRecords.length}</span>}</button><button className="button button-quiet" onClick={onExitArchive}><LogOut size={15} /> Siswa Keluar{exitedRecords.length > 0 && <span className="filter-count">{exitedRecords.length}</span>}</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Tambah Siswa</button></div>} />
    <div className="panel page-panel"><div className="toolbar student-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Cari nama, NIS, atau kelas..." value={search} onChange={(event) => setSearch(event.target.value)} /></div><button type="button" className={`button ${activeFilters ? "button-primary" : "button-quiet"} student-filter-toggle`} aria-expanded={filtersOpen} aria-controls="student-filter-fields" onClick={() => setFiltersOpen((open) => !open)}><Filter size={15} /> Filter{activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}</button><span className="result-count">{filtered.length} siswa</span></div>
      {filtersOpen && <div id="student-filter-fields" className="student-filter-fields">
        <Field label="Kelas"><CustomSelect className="filter-select" value={classFilter} onChange={(event) => setClassFilter(event.target.value)} ariaLabel="Filter kelas" options={["Semua kelas", ...classOptions]} /></Field>
        <Field label="Jenis kelamin"><CustomSelect className="filter-select" value={genderFilter} onChange={(event) => setGenderFilter(event.target.value)} ariaLabel="Filter jenis kelamin" options={["Semua jenis kelamin", ...genderOptions]} /></Field>
        {activeFilters > 0 && <button type="button" className="button button-quiet button-small clear-student-filters" onClick={() => { setClassFilter("Semua kelas"); setGenderFilter("Semua jenis kelamin"); }}>Reset filter</button>}
      </div>}
      <div className="table-scroll"><table className="data-table full-table"><thead><tr>{isAdmin && <th className="selection-column"><input type="checkbox" aria-label="Pilih semua siswa di halaman ini" checked={allFilteredSelected} ref={(element) => { if (element) element.indeterminate = someFilteredSelected && !allFilteredSelected; }} onChange={(event) => toggleAllFiltered(event.target.checked)} disabled={!pagination.items.length || busy} /></th>}<th>No.</th><th>Siswa</th><th>NIS</th><th>Kelas</th><th>Jenis Kelamin</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{pagination.items.map((student, index) => {
        const complete = isStudentComplete(student);
        const studentPhoto = photosByStudent.get(student.id)?.[0];
        const directPhoto = student.fotoProfil && (/^data:image\//i.test(student.fotoProfil)
          || isExternalPhotoUrl(student.fotoProfil) || isFirebaseDownloadUrl(student.fotoProfil))
          ? student.fotoProfil : "";
        return <tr key={student.id} className={complete ? "" : "student-incomplete-row"}>{isAdmin && <td className="selection-column"><input type="checkbox" aria-label={`Pilih ${student.nama}`} checked={selectedIds.has(student.id)} onChange={(event) => setSelectedIds((current) => {
          const next = new Set(current);
          if (event.target.checked) next.add(student.id);
          else next.delete(student.id);
          return next;
        })} disabled={busy} /></td>}<td className="tabular-nums">{pagination.startIndex + index + 1}</td><td><div className="student-cell"><StudentPhotoAvatar name={student.nama} photo={studentPhoto || (student.fotoProfil ? { url: student.fotoProfil } : null)} src={directPhoto} /><b>{student.nama}</b></div></td><td className="tabular-nums">{student.nis || "—"}</td><td><span className="class-tag">{student.kelas || "—"}</span></td><td>{student.jenis_kelamin || "—"}</td><td><span className={`status-tag ${complete ? "status-ok" : "status-incomplete"}`}>{complete ? "Data Lengkap" : "Data Belum Lengkap"}</span></td><td><div className="row-actions"><button className="row-icon" title="Pratinjau siswa" aria-label={`Pratinjau data ${student.nama}`} onClick={() => onPreview(student)}><Eye size={15} /></button><button className="row-icon" title="Edit siswa" onClick={() => onEdit(student)}><Pencil size={15} /></button><button className="row-icon" title="Catat siswa pindah" aria-label={`Catat ${student.nama} pindah`} disabled={busy} onClick={() => onTransfer(student)}><ArrowLeftRight size={15} /></button><button className="row-icon" title="Catat siswa keluar" aria-label={`Catat ${student.nama} keluar`} disabled={busy} onClick={() => onExit(student)}><LogOut size={15} /></button><button className="row-icon" title="Tandai lulus" aria-label={`Tandai ${student.nama} lulus`} disabled={busy} onClick={() => onGraduate(student)}><GraduationCap size={15} /></button>{isAdmin && <button className="row-icon danger-icon" title="Hapus siswa" onClick={() => onDelete(student)}><Trash2 size={15} /></button>}</div></td></tr>;
      })}</tbody></table>{!filtered.length && <EmptyState text={students.length ? "Tidak ada siswa yang cocok dengan pencarian atau filter." : "Belum ada data siswa."} action={!students.length ? "+ Tambah Siswa" : null} onClick={onAdd} />}</div>
      <Pagination total={filtered.length} itemLabel="siswa" page={pagination.page} pageCount={pagination.pageCount} pageSize={pagination.pageSize} startIndex={pagination.startIndex} onPageChange={pagination.setPage} />
    </div>
    {isAdmin && selectedIds.size > 0 && <div className="bulk-selection-bar" role="region" aria-label="Aksi siswa terpilih"><span><b>{selectedIds.size}</b> siswa dipilih</span>{selectedIds.size > 200 && <small>Pilih maksimal 200 siswa untuk aksi massal.</small>}<button className="button button-quiet button-small" onClick={() => { setClassMoveTarget(""); setClassMoveOpen(true); }} disabled={busy || selectedIds.size > 200 || !canMoveClass} title={!canMoveClass ? "Pindah kelas hanya tersedia pada tahun pelajaran aktif." : "Pindah kelas siswa terpilih"}><ArrowLeftRight size={15} /> Pindah Kelas</button><button className="button button-danger button-small" onClick={() => setDeleteSelectedOpen(true)} disabled={busy || selectedIds.size > 200}><Trash2 size={15} /> Hapus Terpilih</button><button className="bulk-clear-button" onClick={() => setSelectedIds(new Set())} disabled={busy}>Batal pilih</button></div>}
    {transferArchiveOpen && <TransferArchiveModal records={transferRecords} busy={busy} isAdmin={isAdmin} onReactivate={onReactivateTransfer} onDelete={onDeleteTransfer} onClose={() => setTransferArchiveOpen(false)} onAdd={() => { setTransferArchiveOpen(false); setTransferSelectOpen(true); }} />}
    {transferSelectOpen && <TransferStudentSelectModal title="Pilih siswa yang pindah" students={students} busy={busy} onClose={() => setTransferSelectOpen(false)} onSelect={(student) => { setTransferSelectOpen(false); onTransfer(student); }} />}
    {exitArchiveOpen && <ExitArchiveModal records={exitedRecords} busy={busy} isAdmin={isAdmin} onReactivate={onReactivateExit} onDelete={onDeleteExit} onClose={() => setExitArchiveOpen(false)} onAdd={() => { setExitArchiveOpen(false); setExitSelectOpen(true); }} />}
    {exitSelectOpen && <TransferStudentSelectModal title="Pilih siswa yang keluar" students={students} busy={busy} onClose={() => setExitSelectOpen(false)} onSelect={(student) => { setExitSelectOpen(false); onExit(student); }} />}
    {deleteSelectedOpen && <ConfirmModal title="Pindahkan siswa terpilih?" text={`Sebanyak ${selectedIds.size} siswa beserta nilai, foto, dan absensi terkait akan dipindahkan ke kotak sampah.`} onCancel={() => setDeleteSelectedOpen(false)} onConfirm={confirmDeleteSelected} busy={busy} confirmLabel="Pindahkan" />}
    {classMoveOpen && <Modal title="Pindah Kelas Siswa" onClose={() => setClassMoveOpen(false)}><form onSubmit={confirmClassMove}><div className="modal-body form-grid">
      <Field label="Kelas awal"><input className="field" value={selectedSourceClasses.join(", ") || "—"} readOnly /></Field>
      <Field label="Kelas tujuan" required><CustomSelect className="field" value={classMoveTarget} onChange={(event) => setClassMoveTarget(event.target.value)} required ariaLabel="Kelas tujuan" placeholder="Pilih kelas tujuan" options={[{ value: "", label: "Pilih kelas tujuan", disabled: true }, ...classes.map((item) => ({ value: item.nama, label: item.nama }))]} /></Field>
      <p className="muted span-two">Pindah kelas berlaku untuk {selectedIds.size} siswa pada tahun pelajaran {year}. Riwayat penempatan tahun lain tetap tersimpan.</p>
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={() => setClassMoveOpen(false)}>Batal</button><button className="button button-primary" disabled={busy || !classMoveTarget}>{busy ? "Memindahkan..." : "Pindah Kelas"}</button></footer></form></Modal>}
    {importOpen && <Modal title="Import Data Siswa" onClose={closeImport} wide><form onSubmit={submitImport}><div className="modal-body form-grid">
      <div className="import-template-card span-two"><span>Unduh template Excel berjudul dengan kolom yang mudah dipahami untuk menyiapkan data siswa.</span><button type="button" className="button button-quiet button-small" onClick={downloadTemplate}><ArrowDownToLine size={15} /> Template Excel</button></div>
      <Field label="Pilih file Excel (.xlsx)" required><input className="field file-field" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required onChange={(event) => { setImportFile(event.target.files?.[0] || null); setImportPreviewRows(null); setImportError(""); setTemplateError(""); }} /></Field>
      {templateError && <p className="form-error span-two">{templateError}</p>}
      {importError && <p className="form-error span-two" role="alert">{importError}</p>}
      {importPreviewRows && <>
        <div className="import-preview-summary span-two"><b>Pratinjau {importPreviewRows.length} siswa</b><span>Periksa data dan kelas sebelum menyimpan.</span></div>
        {importReconciliation.missingClasses.length > 0 && <div className="import-class-warning span-two" role="alert"><div><b>Kelas belum terdaftar</b><p>Tambahkan kelas berikut pada Data Kelas sebelum menyimpan: {importReconciliation.missingClasses.join(", ")}.</p></div><button type="button" className="button button-quiet button-small" onClick={onClasses}>Buka Data Kelas</button></div>}
        <div className="table-scroll span-two"><table className="data-table"><thead><tr><th>No.</th><th>NIS</th><th>Nama siswa</th><th>Kelas</th></tr></thead><tbody>{importReconciliation.students.slice(0, 10).map((student, index) => <tr key={`${student.nis}-${index}`}><td>{index + 1}</td><td>{student.nis}</td><td>{student.nama}</td><td>{student.kelas}</td></tr>)}</tbody></table>{importPreviewRows.length > 10 && <p className="muted">Menampilkan 10 dari {importPreviewRows.length} siswa.</p>}</div>
      </>}
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={closeImport}>Batal</button><button className="button button-primary" disabled={busy || !importFile || Boolean(importPreviewRows && importReconciliation.missingClasses.length)}>{busy ? (importPreviewRows ? "Menyimpan..." : "Memeriksa...") : importPreviewRows ? "Simpan Siswa" : "Pratinjau Data"}</button></footer></form></Modal>}
  </>;
}

function AlumniPage({ alumni, busy, isAdmin, onAdd, onEdit, onPreview, onReactivate, onDelete, onDeleteMany }) {
  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState("Semua tahun");
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  useEffect(() => {
    setSelectedIds((current) => new Set([...current].filter((id) => alumni.some((record) => record.id === id))));
  }, [alumni]);
  const years = [...new Set(alumni.map((record) => record.tahunLulus).filter(Boolean))]
    .sort((left, right) => String(right).localeCompare(String(left)));
  const filtered = [...alumni]
    .filter((record) => `${record.nama || ""} ${record.nis || ""} ${record.kelasTerakhir || ""}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())
      && (yearFilter === "Semua tahun" || record.tahunLulus === yearFilter))
    .sort((left, right) => compareClassThenName(left, right, (record) => record.kelasTerakhir || record.kelas || ""));
  const pagination = usePaginatedItems(filtered, JSON.stringify([search, yearFilter]));
  const allFilteredSelected = pagination.items.length > 0 && pagination.items.every((record) => selectedIds.has(record.id));
  const someFilteredSelected = pagination.items.some((record) => selectedIds.has(record.id));
  const toggleAllFiltered = (checked) => setSelectedIds((current) => {
    const next = new Set(current);
    pagination.items.forEach((record) => checked ? next.add(record.id) : next.delete(record.id));
    return next;
  });
  const confirmDeleteSelected = async () => {
    if (await onDeleteMany([...selectedIds])) {
      setSelectedIds(new Set());
      setDeleteSelectedOpen(false);
    }
  };
  return <>
    <PageTitle title="Data Alumni" action={<button className="button button-primary" onClick={onAdd}><Plus size={16} /> Tambah Alumni</button>} />
    <div className="panel page-panel">
      <div className="toolbar student-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Cari nama, NIS, atau kelas terakhir..." value={search} onChange={(event) => setSearch(event.target.value)} /></div><CustomSelect className="filter-select" value={yearFilter} onChange={(event) => setYearFilter(event.target.value)} ariaLabel="Filter tahun pelajaran lulus" options={["Semua tahun", ...years]} /><span className="result-count">{filtered.length} alumni</span></div>
      <div className="table-scroll"><table className="data-table full-table"><thead><tr>{isAdmin && <th className="selection-column"><input type="checkbox" aria-label="Pilih semua alumni di halaman ini" checked={allFilteredSelected} ref={(element) => { if (element) element.indeterminate = someFilteredSelected && !allFilteredSelected; }} onChange={(event) => toggleAllFiltered(event.target.checked)} disabled={!pagination.items.length || busy} /></th>}<th>No.</th><th>NIS</th><th>Nama Alumni</th><th>Kelas Terakhir</th><th>Tahun Lulus</th><th>Sumber</th><th>Aksi</th></tr></thead><tbody>{pagination.items.map((record, index) => <tr key={record.id}>
        {isAdmin && <td className="selection-column"><input type="checkbox" aria-label={`Pilih alumni ${record.nama || record.nis}`} checked={selectedIds.has(record.id)} onChange={(event) => setSelectedIds((current) => {
          const next = new Set(current);
          if (event.target.checked) next.add(record.id);
          else next.delete(record.id);
          return next;
        })} disabled={busy} /></td>}<td className="tabular-nums">{pagination.startIndex + index + 1}</td><td className="tabular-nums">{record.nis || "—"}</td><td><b>{record.nama || "—"}</b></td><td>{record.kelasTerakhir || record.kelas || "—"}</td><td>{record.tahunLulus || "—"}</td><td>{record.sumber === "kelulusan" ? "Siswa lulus" : "Ditambahkan manual"}</td><td><div className="row-actions"><button className="row-icon" title={`Pratinjau alumni ${record.nama}`} aria-label={`Pratinjau data ${record.nama}`} onClick={() => onPreview(record)}><Eye size={15} /></button><button className="row-icon" title={`Edit alumni ${record.nama}`} aria-label={`Edit alumni ${record.nama}`} onClick={() => onEdit(record)} disabled={busy}><Pencil size={15} /></button>{isAdmin && <><button className="row-icon" title={`Aktifkan kembali ${record.nama}`} aria-label={`Aktifkan kembali ${record.nama}`} onClick={() => onReactivate(record)} disabled={busy}><RotateCcw size={15} /></button><button className="row-icon danger-icon" title={`Hapus alumni ${record.nama}`} aria-label={`Hapus alumni ${record.nama}`} onClick={() => onDelete(record)} disabled={busy}><Trash2 size={15} /></button></>}</div></td>
      </tr>)}</tbody></table>{!filtered.length && <EmptyState text={alumni.length ? "Tidak ada alumni yang cocok dengan pencarian." : "Belum ada data alumni."} action={!alumni.length ? "+ Tambah Alumni" : null} onClick={onAdd} />}</div>
      <Pagination total={filtered.length} itemLabel="alumni" page={pagination.page} pageCount={pagination.pageCount} pageSize={pagination.pageSize} startIndex={pagination.startIndex} onPageChange={pagination.setPage} />
    </div>
    {isAdmin && selectedIds.size > 0 && <div className="bulk-selection-bar" role="region" aria-label="Aksi alumni terpilih"><span><b>{selectedIds.size}</b> alumni dipilih</span>{selectedIds.size > 200 && <small>Pilih maksimal 200 alumni sekali hapus.</small>}<button className="button button-danger button-small" onClick={() => setDeleteSelectedOpen(true)} disabled={busy || selectedIds.size > 200}><Trash2 size={15} /> Hapus Terpilih</button><button className="bulk-clear-button" onClick={() => setSelectedIds(new Set())} disabled={busy}>Batal pilih</button></div>}
    {deleteSelectedOpen && <ConfirmModal title="Pindahkan alumni terpilih?" text={`Sebanyak ${selectedIds.size} alumni akan dipindahkan ke kotak sampah dan masih dapat dipulihkan dari Pengaturan.`} onCancel={() => setDeleteSelectedOpen(false)} onConfirm={confirmDeleteSelected} busy={busy} confirmLabel="Pindahkan" />}
  </>;
}

function AlumniModal({ record, busy, onClose, onSave }) {
  const [form, setForm] = useState({
    nis: record?.nis || "",
    nama: record?.nama || "",
    kelasTerakhir: record?.kelasTerakhir || record?.kelas || "",
    jenis_kelamin: record?.jenis_kelamin || "",
    tempat_lahir: record?.tempat_lahir || "",
    tanggal_lahir: record?.tanggal_lahir || "",
    tahunLulus: record?.tahunLulus || "",
    ...Object.fromEntries(OPTIONAL_STUDENT_FIELD_GROUPS.flatMap((group) => group.fields.map((field) => [
      field.key, getStudentProfileFieldValue(field, record),
    ]))),
  });
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const changeProfileField = (field) => (event) => setForm((current) => ({
    ...current,
    [field.key]: sanitizeStudentProfileInput(field, event.target.value),
  }));
  return <Modal title={record ? "Edit data alumni" : "Tambah alumni"} onClose={onClose} wide>
    <form onSubmit={(event) => { event.preventDefault(); onSave(form); }}><div className="modal-body form-grid">
      <Field label="NIS" required><input className="field" type="text" inputMode="numeric" maxLength={10} pattern="[0-9]{1,10}" value={form.nis} onChange={change("nis")} required /></Field>
      <Field label="Nama lengkap" required><input className="field" maxLength={120} value={form.nama} onChange={change("nama")} required /></Field>
      <Field label="Kelas terakhir" required><input className="field" value={form.kelasTerakhir} onChange={change("kelasTerakhir")} required /></Field>
      <Field label="Jenis kelamin" required><CustomSelect className="field" value={form.jenis_kelamin} onChange={change("jenis_kelamin")} required ariaLabel="Jenis kelamin alumni" placeholder="Pilih jenis kelamin" options={[{ value: "", label: "Pilih jenis kelamin", disabled: true }, "Laki-laki", "Perempuan"]} /></Field>
      <Field label="Tempat lahir" required><input className="field" value={form.tempat_lahir} onChange={change("tempat_lahir")} required /></Field>
      <Field label="Tanggal lahir" required><DatePicker ariaLabel="Tanggal lahir alumni" value={form.tanggal_lahir} onChange={change("tanggal_lahir")} required /></Field>
      <Field label="Tahun pelajaran lulus" required><input className="field" inputMode="numeric" placeholder="2025/2026" pattern="[0-9]{4}/[0-9]{4}" maxLength={9} value={form.tahunLulus} onChange={change("tahunLulus")} required /></Field>
      {OPTIONAL_STUDENT_FIELD_GROUPS.map((group) => <section className="student-extra-section span-two" key={group.title}>
        <div className="student-photo-heading"><h3>{group.title}</h3><small>{group.fields.filter((field) => String(form[field.key] || "").trim()).length}/{group.fields.length} data terisi</small></div>
        <div className="form-grid">{group.fields.map((field) => <Field label={field.label} key={field.key}>
          <StudentProfileFieldInput
            field={field}
            value={form[field.key]}
            onChange={field.numericOnly || field.numericFormat ? changeProfileField(field) : change(field.key)}
          />
        </Field>)}</div>
      </section>)}
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : record ? "Simpan Perubahan" : "Tambah Alumni"}</button></footer></form>
  </Modal>;
}

function GraduateStudentModal({ student, year, busy, onClose, onSave }) {
  return <Modal title="Tandai siswa lulus" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); onSave(); }}><div className="modal-body form-grid">
      <p className="muted span-two">Data {student.nama} akan disimpan pada Data Alumni dan tidak lagi tampil di daftar siswa aktif.</p>
      <div className="field-help span-two">Tahun kelulusan otomatis mengikuti tahun pelajaran aktif: <b>{year}</b>.</div>
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Memproses..." : "Simpan sebagai Alumni"}</button></footer></form>
  </Modal>;
}

function TransferManagementPage({ students, records, busy, isAdmin, onSave, onBack, onReactivate, onDelete }) {
  const [studentId, setStudentId] = useState("");
  const [form, setForm] = useState({ pindahTanggal: "", sekolahTujuan: "", alasanPindah: "" });
  const selectedStudent = students.find((item) => item.id === studentId);
  return <><PageTitle title="Siswa Pindah" action={<button type="button" className="button button-quiet" onClick={onBack}><ArrowLeft size={16} /> Kembali ke Data Siswa</button>} />
    <div className="panel page-panel">
      {!selectedStudent && <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>NIS</th><th>Nama</th><th>Kelas</th><th>Aksi</th></tr></thead><tbody>{students.map((student) => <tr key={student.id}><td>{student.nis || "—"}</td><td><b>{student.nama}</b></td><td>{student.kelas || "—"}</td><td><button type="button" className="button button-primary button-small" disabled={busy} onClick={() => { setStudentId(student.id); setForm({ pindahTanggal: "", sekolahTujuan: "", alasanPindah: "" }); }}>Catat Pindah</button></td></tr>)}</tbody></table>{!students.length && <EmptyState text="Belum ada siswa aktif." />}</div>}
      {selectedStudent && <form className="form-grid" onSubmit={async (event) => { event.preventDefault(); if (await onSave(selectedStudent, form)) { setStudentId(""); setForm({ pindahTanggal: "", sekolahTujuan: "", alasanPindah: "" }); } }}>
        <p className="muted span-two">Siswa: <b>{selectedStudent.nama}</b> · {selectedStudent.kelas}</p>
        <Field label="Tanggal pindah" required><DatePicker ariaLabel="Tanggal pindah" value={form.pindahTanggal} onChange={(event) => setForm((current) => ({ ...current, pindahTanggal: event.target.value }))} required /></Field>
        <Field label="Sekolah tujuan" required><input className="field" value={form.sekolahTujuan} onChange={(event) => setForm((current) => ({ ...current, sekolahTujuan: event.target.value }))} required /></Field>
        <Field label="Alasan pindah" required><textarea className="field field-textarea" rows={3} value={form.alasanPindah} onChange={(event) => setForm((current) => ({ ...current, alasanPindah: event.target.value }))} required /></Field>
        <footer className="modal-foot span-two"><button type="button" className="button button-quiet" onClick={() => setStudentId("")}>Batal</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Siswa Pindah"}</button></footer>
      </form>}
      <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>NIS</th><th>Nama</th><th>Kelas terakhir</th><th>Tanggal pindah</th><th>Sekolah tujuan</th><th>Alasan</th><th>Aksi</th></tr></thead><tbody>{records.map((record) => <tr key={record.id}><td>{record.nis || "—"}</td><td><b>{record.nama}</b></td><td>{record.kelas || "—"}</td><td>{record.pindahTanggal ? formatDateId(record.pindahTanggal) : "—"}</td><td>{record.sekolahTujuan || "—"}</td><td>{record.alasanPindah || "—"}</td><td><div className="row-actions"><button type="button" className="row-icon" title="Aktifkan kembali" disabled={busy} onClick={() => onReactivate(record)}><RotateCcw size={15} /></button>{isAdmin && <button type="button" className="row-icon danger-icon" title="Hapus" disabled={busy} onClick={() => onDelete(record)}><Trash2 size={15} /></button>}</div></td></tr>)}</tbody></table>{!records.length && <EmptyState text="Belum ada siswa yang dicatat pindah." />}</div>
    </div>
  </>;
}

function ExitManagementPage({ students, records, busy, isAdmin, onSave, onBack, onReactivate, onDelete }) {
  const [studentId, setStudentId] = useState("");
  const [form, setForm] = useState({ keluarTanggal: "", alasanKeluar: "" });
  const selectedStudent = students.find((item) => item.id === studentId);
  return <><PageTitle title="Siswa Keluar" action={<button type="button" className="button button-quiet" onClick={onBack}><ArrowLeft size={16} /> Kembali ke Data Siswa</button>} />
    <div className="panel page-panel">
      {!selectedStudent && <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>NIS</th><th>Nama</th><th>Kelas</th><th>Aksi</th></tr></thead><tbody>{students.map((student) => <tr key={student.id}><td>{student.nis || "—"}</td><td><b>{student.nama}</b></td><td>{student.kelas || "—"}</td><td><button type="button" className="button button-primary button-small" disabled={busy} onClick={() => { setStudentId(student.id); setForm({ keluarTanggal: "", alasanKeluar: "" }); }}>Catat Keluar</button></td></tr>)}</tbody></table>{!students.length && <EmptyState text="Belum ada siswa aktif." />}</div>}
      {selectedStudent && <form className="form-grid" onSubmit={async (event) => { event.preventDefault(); if (await onSave(selectedStudent, form)) { setStudentId(""); setForm({ keluarTanggal: "", alasanKeluar: "" }); } }}>
        <p className="muted span-two">Siswa: <b>{selectedStudent.nama}</b> · {selectedStudent.kelas}</p>
        <Field label="Tanggal keluar" required><DatePicker ariaLabel="Tanggal keluar" value={form.keluarTanggal} onChange={(event) => setForm((current) => ({ ...current, keluarTanggal: event.target.value }))} required /></Field>
        <Field label="Alasan keluar" required><textarea className="field field-textarea" rows={3} value={form.alasanKeluar} onChange={(event) => setForm((current) => ({ ...current, alasanKeluar: event.target.value }))} required /></Field>
        <footer className="modal-foot span-two"><button type="button" className="button button-quiet" onClick={() => setStudentId("")}>Batal</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Siswa Keluar"}</button></footer>
      </form>}
      <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>NIS</th><th>Nama</th><th>Kelas terakhir</th><th>Tanggal keluar</th><th>Alasan</th><th>Aksi</th></tr></thead><tbody>{records.map((record) => <tr key={record.id}><td>{record.nis || "—"}</td><td><b>{record.nama}</b></td><td>{record.kelas || "—"}</td><td>{record.keluarTanggal ? formatDateId(record.keluarTanggal) : "—"}</td><td>{record.alasanKeluar || "—"}</td><td><div className="row-actions"><button type="button" className="row-icon" title="Aktifkan kembali" disabled={busy} onClick={() => onReactivate(record)}><RotateCcw size={15} /></button>{isAdmin && <button type="button" className="row-icon danger-icon" title="Hapus" disabled={busy} onClick={() => onDelete(record)}><Trash2 size={15} /></button>}</div></td></tr>)}</tbody></table>{!records.length && <EmptyState text="Belum ada siswa yang dicatat keluar." />}</div>
    </div>
  </>;
}

function TransferStudentModal({ student, busy, onClose, onSave }) {
  const [form, setForm] = useState({ pindahTanggal: "", sekolahTujuan: "", alasanPindah: "" });
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return <Modal title="Catat siswa pindah" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); onSave(form); }}><div className="modal-body form-grid">
      <p className="muted span-two">Data {student.nama} akan disimpan sebagai riwayat siswa pindah dan dikeluarkan dari daftar siswa aktif.</p>
      <Field label="Tanggal pindah" required><DatePicker ariaLabel="Tanggal pindah" value={form.pindahTanggal} onChange={change("pindahTanggal")} required /></Field>
      <Field label="Sekolah tujuan" required><input className="field" maxLength={180} value={form.sekolahTujuan} onChange={change("sekolahTujuan")} required /></Field>
      <Field label="Alasan pindah" required><textarea className="field field-textarea" rows={3} value={form.alasanPindah} onChange={change("alasanPindah")} required /></Field>
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Siswa Pindah"}</button></footer></form>
  </Modal>;
}

function StudentExitModal({ student, busy, onClose, onSave }) {
  const [form, setForm] = useState({ keluarTanggal: "", alasanKeluar: "" });
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  return <Modal title="Catat siswa keluar" onClose={onClose}>
    <form onSubmit={(event) => { event.preventDefault(); onSave(form); }}><div className="modal-body form-grid">
      <p className="muted span-two">Data {student.nama} akan dipindahkan ke arsip siswa keluar dan tidak lagi tampil di daftar siswa aktif.</p>
      <Field label="Tanggal keluar" required><DatePicker ariaLabel="Tanggal keluar" value={form.keluarTanggal} onChange={change("keluarTanggal")} required /></Field>
      <Field label="Alasan keluar" required><textarea className="field field-textarea" rows={3} value={form.alasanKeluar} onChange={change("alasanKeluar")} required /></Field>
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Siswa Keluar"}</button></footer></form>
  </Modal>;
}

function TransferArchiveModal({ records, busy, isAdmin, onReactivate, onDelete, onClose, onAdd }) {
  const sorted = [...records].sort((left, right) => compareClassThenName(left, right)
    || String(right.pindahTanggal || "").localeCompare(String(left.pindahTanggal || "")));
  return <Modal title="Arsip siswa pindah" onClose={onClose} wide>
    <div className="modal-body"><div className="table-scroll"><table className="data-table full-table"><thead><tr><th>NIS</th><th>Nama</th><th>Kelas terakhir</th><th>Tanggal pindah</th><th>Sekolah tujuan</th><th>Alasan</th><th>Aksi</th></tr></thead><tbody>{sorted.map((record) => <tr key={record.id}>
      <td>{record.nis || "—"}</td><td><b>{record.nama || "—"}</b></td><td>{record.kelas || "—"}</td><td>{record.pindahTanggal ? formatDateId(record.pindahTanggal) : "—"}</td><td>{record.sekolahTujuan || "—"}</td><td>{record.alasanPindah || "—"}</td><td><div className="row-actions"><button className="row-icon" title="Aktifkan kembali siswa" aria-label={`Aktifkan kembali ${record.nama}`} disabled={busy} onClick={() => onReactivate(record)}><RotateCcw size={15} /></button>{isAdmin && <button className="row-icon danger-icon" title="Pindahkan siswa ke kotak sampah" aria-label={`Hapus arsip ${record.nama}`} disabled={busy} onClick={() => onDelete(record)}><Trash2 size={15} /></button>}</div></td>
    </tr>)}</tbody></table>{!sorted.length && <EmptyState text="Belum ada siswa yang dicatat pindah." />}</div></div>
    <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Tutup</button><button type="button" className="button button-primary" onClick={onAdd}><Plus size={15} /> Catat Siswa Pindah</button></footer>
  </Modal>;
}

function ExitArchiveModal({ records, busy, isAdmin, onReactivate, onDelete, onClose, onAdd }) {
  const sorted = [...records].sort((left, right) => compareClassThenName(left, right)
    || String(right.keluarTanggal || "").localeCompare(String(left.keluarTanggal || "")));
  return <Modal title="Arsip siswa keluar" onClose={onClose} wide>
    <div className="modal-body"><div className="table-scroll"><table className="data-table full-table"><thead><tr><th>NIS</th><th>Nama</th><th>Kelas terakhir</th><th>Tanggal keluar</th><th>Alasan keluar</th><th>Aksi</th></tr></thead><tbody>{sorted.map((record) => <tr key={record.id}>
      <td>{record.nis || "—"}</td><td><b>{record.nama || "—"}</b></td><td>{record.kelas || "—"}</td><td>{record.keluarTanggal ? formatDateId(record.keluarTanggal) : "—"}</td><td>{record.alasanKeluar || "—"}</td><td><div className="row-actions"><button className="row-icon" title="Aktifkan kembali siswa" aria-label={`Aktifkan kembali ${record.nama}`} disabled={busy} onClick={() => onReactivate(record)}><RotateCcw size={15} /></button>{isAdmin && <button className="row-icon danger-icon" title="Pindahkan siswa ke kotak sampah" aria-label={`Hapus arsip ${record.nama}`} disabled={busy} onClick={() => onDelete(record)}><Trash2 size={15} /></button>}</div></td>
    </tr>)}</tbody></table>{!sorted.length && <EmptyState text="Belum ada siswa yang dicatat keluar." />}</div></div>
    <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Tutup</button><button type="button" className="button button-primary" onClick={onAdd}><Plus size={15} /> Catat Siswa Keluar</button></footer>
  </Modal>;
}

function TransferStudentSelectModal({ title, students, busy, onClose, onSelect }) {
  const [studentId, setStudentId] = useState("");
  const studentOptions = [...students].sort(compareClassThenName)
    .map((student) => ({ value: student.id, label: `${student.nama} · ${student.nis || "Tanpa NIS"}` }));
  const selectStudent = () => {
    const student = students.find((item) => item.id === studentId);
    if (student) onSelect(student);
  };
  return <Modal title={title} onClose={onClose}>
    <div className="modal-body form-grid">
      <Field label="Siswa" required><CustomSelect className="field" value={studentId} onChange={(event) => setStudentId(event.target.value)} ariaLabel="Pilih siswa" placeholder="Pilih siswa" options={[{ value: "", label: "Pilih siswa", disabled: true }, ...studentOptions]} /></Field>
    </div>
    <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button type="button" className="button button-primary" onClick={selectStudent} disabled={busy || !studentId}>Lanjutkan</button></footer>
  </Modal>;
}

function ClassesModal({ classes, gradeLevels, isAdmin, busy, year, onLoadUsers, onClose, onSave, onDelete, pageMode = false }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [form, setForm] = useState({ nama: "", tingkat: "", waliKelas: "" });
  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(isAdmin);
  const [usersError, setUsersError] = useState("");
  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    setUsersLoading(true);
    setUsersError("");
    onLoadUsers().then((items) => {
      if (!Array.isArray(items)) throw new Error("Daftar pengguna tidak valid.");
      if (active) setUsers(items);
    }).catch((error) => {
      if (active) setUsersError(getError(error));
    }).finally(() => {
      if (active) setUsersLoading(false);
    });
    return () => { active = false; };
  }, [isAdmin, onLoadUsers]);
  const save = async (event) => {
    event.preventDefault();
    const assignedWali = homeroomByClass.get(form.nama.trim());
    if (assignedWali?.length > 1) return;
    if (await onSave({ ...form, waliKelas: assignedWali?.[0]?.nama || "" }, editing)) {
      setForm({ nama: "", tingkat: "", waliKelas: "" });
      setAdding(false);
      setEditing(null);
    }
  };
  const edit = (item) => {
    const assignedWali = homeroomByClass.get(String(item.nama || "").trim())?.[0]?.nama || "";
    setForm({ nama: item.nama || "", tingkat: item.tingkat || "", waliKelas: assignedWali });
    setEditing(item);
    setAdding(true);
  };
  const startAdding = () => {
    setForm({ nama: "", tingkat: "", waliKelas: "" });
    setEditing(null);
    setAdding(true);
  };
  const cancelForm = () => {
    setForm({ nama: "", tingkat: "", waliKelas: "" });
    setEditing(null);
    setAdding(false);
  };
  const remove = async () => {
    if (deleteTarget && await onDelete(deleteTarget)) setDeleteTarget(null);
  };
  const sortedClasses = [...classes].sort((left, right) => String(left.nama || "").localeCompare(String(right.nama || ""), "id"));
  const homeroomByClass = new Map();
  users.filter((user) => user.aktif === true && String(user.role || "").trim().toLocaleLowerCase("id-ID") === "guru")
    .forEach((user) => {
      const assigned = Array.isArray(user.kelasIds) ? user.kelasIds : user.kelas ? [user.kelas] : [];
      if (assigned.length !== 1) return;
      const className = String(assigned[0] || "").trim();
      if (!className) return;
      homeroomByClass.set(className, [...(homeroomByClass.get(className) || []), user]);
    });
  const duplicateHomerooms = [...homeroomByClass.entries()].filter(([, assigned]) => assigned.length > 1);
  const formHomerooms = homeroomByClass.get(form.nama.trim()) || [];
  const formWaliKelas = formHomerooms.length === 1 ? formHomerooms[0].nama || "" : "";
  const classTable = <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>Nama Kelas</th><th>Tingkat</th><th>Wali Kelas</th>{isAdmin && <th>Aksi</th>}</tr></thead><tbody>{sortedClasses.map((item) => {
    const assigned = homeroomByClass.get(String(item.nama || "").trim()) || [];
    const waliName = assigned.length === 1 ? assigned[0].nama || "—" : assigned.length > 1 ? "Konflik: beberapa Wali Kelas" : "Belum ditugaskan";
    return <tr key={item.id}><td><b>{item.nama}</b></td><td>{item.tingkat}</td><td>{waliName}</td>{isAdmin && <td><div className="row-actions"><button className="row-icon" title={`Edit kelas ${item.nama}`} disabled={busy} onClick={() => edit(item)}><Pencil size={15} /></button><button className="row-icon danger-icon" title={`Hapus kelas ${item.nama}`} disabled={busy} onClick={() => setDeleteTarget(item)}><Trash2 size={15} /></button></div></td>}</tr>;
  })}</tbody></table>{!sortedClasses.length && <EmptyState text="Belum ada data kelas." />}</div>;
  const classForm = <div className="form-grid">
    <Field label="Nama kelas" required><input className="field" value={form.nama} onChange={(event) => setForm((current) => ({ ...current, nama: event.target.value }))} placeholder="Contoh: VI A" required /></Field>
    <Field label="Tingkat kelas" required><CustomSelect className="field" value={form.tingkat} onChange={(event) => setForm((current) => ({ ...current, tingkat: event.target.value }))} required ariaLabel="Tingkat kelas" placeholder="Pilih tingkat" options={[{ value: "", label: "Pilih tingkat", disabled: true }, ...gradeLevels]} /></Field>
    <Field label="Wali kelas"><input className="field" value={formHomerooms.length > 1 ? "Konflik: lebih dari satu Wali Kelas" : formWaliKelas || "Belum ditugaskan di Manajemen Pengguna"} readOnly /></Field>
    {usersError && <span className="form-error span-two">Daftar pengguna gagal dimuat: {usersError}</span>}
  </div>;
  const content = <>
    <div className="modal-body">
      {duplicateHomerooms.length > 0 && <div className="inline-error" role="alert">{duplicateHomerooms.map(([className, assigned]) => `Kelas ${className} memiliki lebih dari satu Wali Kelas: ${assigned.map((item) => item.nama).filter(Boolean).join(", ")}.`).join(" ")}</div>}
      {adding && !pageMode
        ? <form onSubmit={save}>{classForm}<footer className="modal-foot span-two"><button type="button" className="button button-quiet" onClick={cancelForm}>Kembali</button><button type="submit" className="button button-primary" disabled={busy || usersLoading || formHomerooms.length > 1}>{busy ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Simpan Kelas"}</button></footer></form>
        : (pageMode && adding ? null : classTable)}
    </div>
    {!adding && <footer className="modal-foot">{pageMode ? <button type="button" className="button button-quiet" onClick={onClose}><ArrowLeft size={16} /> Kembali ke Data Siswa</button> : <button type="button" className="button button-quiet" onClick={onClose}>Tutup</button>}{isAdmin && <button type="button" className="button button-primary" onClick={startAdding}><Plus size={16} /> Tambah Kelas</button>}</footer>}
    {pageMode && adding && <Modal title={editing ? "Edit Kelas" : "Tambah Kelas"} onClose={cancelForm}>
      <form onSubmit={save}><div className="modal-body">{classForm}</div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={cancelForm}>Batal</button><button type="submit" className="button button-primary" disabled={busy || usersLoading || formHomerooms.length > 1}>{busy ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Simpan Kelas"}</button></footer></form>
    </Modal>}
    {deleteTarget && <ConfirmModal title="Hapus kelas?" text={`Kelas ${deleteTarget.nama} akan dihapus dari tahun pelajaran aktif. Kelas yang masih digunakan siswa aktif tidak dapat dihapus.`} onCancel={() => setDeleteTarget(null)} onConfirm={remove} busy={busy} />}
  </>;
  if (pageMode) return <><PageTitle eyebrow={`TAHUN PELAJARAN ${year}`} title="Data Kelas" />{content}</>;
  return <Modal title={`Data Kelas · ${year}`} onClose={onClose} wide>{content}</Modal>;
}

function SubjectsModal({ subjects, gradeLevels, busy, loading, loadError, isAdmin, onRetry, onClose, onSave, onDelete, pageMode = false }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [gradeLevelError, setGradeLevelError] = useState("");
  const [form, setForm] = useState({ nama: "", kode: "", jenjangKelas: [], kategori: "", namaGuru: "" });
  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!form.jenjangKelas.length) {
      setGradeLevelError("Pilih minimal satu jenjang kelas.");
      return;
    }
    if (await onSave(form, editing?.id || "")) {
      setForm({ nama: "", kode: "", jenjangKelas: [], kategori: "", namaGuru: "" });
      setGradeLevelError("");
      setAdding(false);
      setEditing(null);
    }
  };
  const edit = (subject) => {
    const savedLevels = Array.isArray(subject.jenjangKelas) ? subject.jenjangKelas : [];
    setForm({
      nama: subject.nama,
      kode: subject.kode || "",
      jenjangKelas: savedLevels.length ? gradeLevels.filter((level) => savedLevels.includes(level)) : [...gradeLevels],
      kategori: subject.kategori,
      namaGuru: subject.namaGuru,
    });
    setGradeLevelError("");
    setEditing(subject);
    setAdding(true);
  };
  const startAdding = () => {
    setForm({ nama: "", kode: "", jenjangKelas: [], kategori: "", namaGuru: "" });
    setGradeLevelError("");
    setEditing(null);
    setAdding(true);
  };
  const closeForm = () => {
    setForm({ nama: "", kode: "", jenjangKelas: [], kategori: "", namaGuru: "" });
    setGradeLevelError("");
    setEditing(null);
    setAdding(false);
  };
  const toggleGradeLevel = (level) => {
    setForm((current) => {
      const selected = new Set(current.jenjangKelas);
      if (selected.has(level)) selected.delete(level);
      else selected.add(level);
      return { ...current, jenjangKelas: gradeLevels.filter((item) => selected.has(item)) };
    });
    setGradeLevelError("");
  };
  const confirmDelete = async () => {
    if (deleteTarget && await onDelete(deleteTarget.id)) setDeleteTarget(null);
  };
  const sortedSubjects = [...subjects].sort((left, right) => String(left.nama || "").localeCompare(String(right.nama || ""), "id"));
  const subjectForm = <div className="form-grid">
    <Field label="Nama mata pelajaran" required><input className="field" maxLength={120} value={form.nama} onChange={(event) => setForm((current) => ({ ...current, nama: event.target.value }))} placeholder="Contoh: Bahasa Jawa" required /></Field>
    <Field label="Kode mapel"><input className="field" maxLength={20} value={form.kode} onChange={(event) => setForm((current) => ({ ...current, kode: event.target.value }))} placeholder="Contoh: MTK" /></Field>
    <fieldset className="subject-grade-level-field">
      <legend>Jenjang kelas <i>*</i></legend>
      {gradeLevels.length
        ? <div className="subject-grade-level-options">{gradeLevels.map((level) => <label className="subject-grade-level-option" key={level}><input type="checkbox" checked={form.jenjangKelas.includes(level)} onChange={() => toggleGradeLevel(level)} /><span>{level}</span></label>)}</div>
        : <span className="form-error">Atur jenjang pendidikan sekolah terlebih dahulu.</span>}
      {gradeLevelError && <span className="form-error">{gradeLevelError}</span>}
    </fieldset>
    <Field label="Kategori" required><CustomSelect className="field" value={form.kategori} onChange={(event) => setForm((current) => ({ ...current, kategori: event.target.value }))} required ariaLabel="Kategori mata pelajaran" placeholder="Pilih kategori" options={[{ value: "", label: "Pilih kategori", disabled: true }, "Umum", "Mulok"]} /></Field>
    <Field label="Nama guru" required><input className="field" maxLength={120} value={form.namaGuru} onChange={(event) => setForm((current) => ({ ...current, namaGuru: event.target.value }))} required /></Field>
  </div>;
  if (pageMode) return <>
    <PageTitle title="Data Mata Pelajaran" action={<button type="button" className="button button-quiet" onClick={onClose}><ArrowLeft size={16} /> Kembali ke Nilai Ujian</button>} />
    <section className="page-section subjects-page">
      {loadError && <div className="inline-error">{loadError}<button type="button" onClick={onRetry}>Coba lagi</button></div>}
      {loading ? <SettingsInlineSkeleton /> : <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>Nama Mata Pelajaran</th><th>Kode Mapel</th><th>Jenjang Kelas</th><th>Kategori</th><th>Nama Guru</th><th>Aksi</th></tr></thead><tbody>{sortedSubjects.map((item) => {
        const levels = Array.isArray(item.jenjangKelas) && item.jenjangKelas.length ? item.jenjangKelas.join(", ") : "Semua jenjang";
        return <tr key={item.id}><td><b>{item.nama}</b></td><td>{item.kode || "—"}</td><td title={levels}>{levels}</td><td>{item.kategori}</td><td>{item.namaGuru}</td><td><div className="row-actions"><button className="row-icon" title="Edit mata pelajaran" disabled={busy} onClick={() => edit(item)}><Pencil size={15} /></button>{isAdmin && <button className="row-icon danger-icon" title="Hapus mata pelajaran" disabled={busy} onClick={() => setDeleteTarget(item)}><Trash2 size={15} /></button>}</div></td></tr>;
      })}</tbody></table>{!sortedSubjects.length && <EmptyState text="Belum ada data mata pelajaran." />}</div>}
      {!loading && <footer className="modal-foot"><button type="button" className="button button-primary" disabled={busy} onClick={startAdding}><Plus size={16} /> Tambah Mata Pelajaran</button></footer>}
    </section>
    {adding && <Modal title={editing ? "Edit Mata Pelajaran" : "Tambah Mata Pelajaran"} onClose={closeForm} wide>
      <form onSubmit={save}>
        <div className="modal-body">{subjectForm}</div>
        <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={closeForm}>Batal</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Simpan Mata Pelajaran"}</button></footer>
      </form>
    </Modal>}
    {deleteTarget && <ConfirmModal title={`Hapus ${deleteTarget.nama}?`} text="Nilai lama tetap tersimpan sebagai riwayat." onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete} busy={busy} confirmLabel="Hapus" />}
  </>;
  const pageContent = <>
    <div className="modal-body">
      {loadError && <div className="inline-error">{loadError}<button type="button" onClick={onRetry}>Coba lagi</button></div>}
      {adding ? <form className="form-grid" onSubmit={save}>{subjectForm}<footer className="modal-foot span-two"><button type="button" className="button button-quiet" onClick={closeForm}>Kembali</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : editing ? "Simpan Perubahan" : "Simpan Mata Pelajaran"}</button></footer></form> : loading ? <SettingsInlineSkeleton /> : <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>Nama Mata Pelajaran</th><th>Kode Mapel</th><th>Jenjang Kelas</th><th>Kategori</th><th>Nama Guru</th><th>Aksi</th></tr></thead><tbody>{sortedSubjects.map((item) => {
        const levels = Array.isArray(item.jenjangKelas) && item.jenjangKelas.length ? item.jenjangKelas.join(", ") : "Semua jenjang";
        return <tr key={item.id}><td><b>{item.nama}</b></td><td>{item.kode || "—"}</td><td title={levels}>{levels}</td><td>{item.kategori}</td><td>{item.namaGuru}</td><td><div className="row-actions"><button className="row-icon" title="Edit mata pelajaran" disabled={busy} onClick={() => edit(item)}><Pencil size={15} /></button>{isAdmin && <button className="row-icon danger-icon" title="Hapus mata pelajaran" disabled={busy} onClick={() => setDeleteTarget(item)}><Trash2 size={15} /></button>}</div></td></tr>;
      })}</tbody></table>{!sortedSubjects.length && <EmptyState text="Belum ada data mata pelajaran." />}</div>}
    </div>
    {!adding && <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Tutup</button><button type="button" className="button button-primary" disabled={busy || loading} onClick={startAdding}><Plus size={16} /> Tambah Mata Pelajaran</button></footer>}
    {deleteTarget && <ConfirmModal title={`Hapus ${deleteTarget.nama}?`} text="Nilai lama tetap tersimpan sebagai riwayat." onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete} busy={busy} confirmLabel="Hapus" />}
  </>;
  return <Modal title="Data Mata Pelajaran" onClose={onClose} wide>{pageContent}</Modal>;
}

function AcademicYearsPage({ years, registeredYears, activeYear, onAdd, onEdit, onDelete, onBack, isAdmin, busy }) {
  const recordByYear = new Map(registeredYears.map((item) => [item.tahun, item]));
  return <><PageTitle title="Tahun Pelajaran" action={<div className="page-actions">{isAdmin && <button className="button button-primary" onClick={onAdd}><Plus size={16} /> Tambah Tahun Pelajaran</button>}<button type="button" className="button button-quiet" onClick={onBack}><ArrowLeft size={16} /> Kembali ke Data Siswa</button></div>} />
    <div className="panel page-panel">
      <div className="table-scroll"><table className="data-table full-table"><thead><tr><th>Tahun Pelajaran</th><th>Mulai Tanggal</th><th>Akhir Tanggal</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{years.map((item) => {
        const record = recordByYear.get(item);
        return <tr key={item}><td><b>{item}</b></td><td>{record?.tanggalMulai ? formatDateId(record.tanggalMulai) : "—"}</td><td>{record?.tanggalAkhir ? formatDateId(record.tanggalAkhir) : "—"}</td><td><span className={`status-tag ${item === activeYear ? "status-ok" : "status-warn"}`}>{item === activeYear ? "Aktif" : "Arsip"}</span></td><td><div className="row-actions">{record && isAdmin && <button className="row-icon" title="Edit tahun pelajaran" aria-label={`Edit tahun ${item}`} disabled={busy} onClick={() => onEdit(record)}><Pencil size={15} /></button>}{record && isAdmin && item !== activeYear && record.rolloverCompleted !== false && <button className="row-icon danger-icon" title="Hapus tahun kosong" aria-label={`Hapus tahun ${item}`} disabled={busy} onClick={() => onDelete(record)}><Trash2 size={15} /></button>}</div></td></tr>;
      })}</tbody></table></div>
    </div>
  </>;
}

function AcademicYearModal({ record, years, activeYear, busy, onClose, onSave }) {
  const [value, setValue] = useState(record?.tahun || "");
  const [tanggalMulai, setTanggalMulai] = useState(record?.tanggalMulai || "");
  const [tanggalAkhir, setTanggalAkhir] = useState(record?.tanggalAkhir || "");
  const [advanceStudents, setAdvanceStudents] = useState(Boolean(record?.rolloverOptions?.naikkanKelas));
  const [graduateFinal, setGraduateFinal] = useState(Boolean(record?.rolloverOptions?.luluskanKelasAkhir));
  const [error, setError] = useState("");
  const isNextYear = !record && isNextAcademicYear(activeYear, value);
  const submit = async (event) => {
    event.preventDefault();
    if (!isValidAcademicYear(value)) {
      setError("Gunakan format tahun berurutan, misalnya 2026/2027.");
      return;
    }
    const existingYear = years.find((item) => item.tahun === value);
    const canResumeRollover = isNextYear && existingYear?.rolloverCompleted === false;
    if (!record && existingYear && !canResumeRollover) {
      setError("Tahun pelajaran tersebut sudah terdaftar.");
      return;
    }
    if (record && value !== record.tahun) {
      setError("Nama tahun pelajaran menjadi kunci arsip dan tidak dapat diubah.");
      return;
    }
    if (!isValidAcademicYearRange(tanggalMulai, tanggalAkhir)) {
      setError("Pastikan tanggal mulai dan akhir valid, serta tanggal akhir tidak sebelum tanggal mulai.");
      return;
    }
    setError("");
    await onSave({ tahun: value, tanggalMulai, tanggalAkhir }, { advanceStudents, graduateFinal });
  };
  return <Modal title={record ? "Edit Tahun Pelajaran" : "Tambah Tahun Pelajaran"} onClose={onClose}>
    <form onSubmit={submit}><div className="modal-body form-grid">
      <Field label="Tahun pelajaran" required><input className="field" value={value} onChange={(event) => {
        const nextValue = event.target.value;
        setValue(nextValue);
        const pendingYear = years.find((item) => item.tahun === nextValue && item.rolloverCompleted === false);
        if (pendingYear) {
          setAdvanceStudents(Boolean(pendingYear.rolloverOptions?.naikkanKelas));
          setGraduateFinal(Boolean(pendingYear.rolloverOptions?.luluskanKelasAkhir));
        }
      }} placeholder="2026/2027" maxLength={9} pattern="[0-9]{4}/[0-9]{4}" readOnly={Boolean(record)} required /></Field>
      <Field label="Mulai tanggal" required><DatePicker ariaLabel="Tanggal mulai tahun pelajaran" value={tanggalMulai} onChange={(event) => setTanggalMulai(event.target.value)} required /></Field>
      <Field label="Akhir tanggal" required><DatePicker ariaLabel="Tanggal akhir tahun pelajaran" value={tanggalAkhir} onChange={(event) => setTanggalAkhir(event.target.value)} required /></Field>
      {!record && isNextYear && <>
        <div className="field-help span-two">Tahun terbaru akan langsung aktif. Nilai dan foto lama tetap sebagai arsip dan tidak dibawa ke tahun baru.</div>
        <label className="academic-year-checkbox span-two"><input type="checkbox" checked={advanceStudents} onChange={(event) => setAdvanceStudents(event.target.checked)} /><span>Naikkan kelas siswa sesuai tingkat berikutnya</span></label>
        <label className="academic-year-checkbox span-two"><input type="checkbox" checked={graduateFinal} onChange={(event) => setGraduateFinal(event.target.checked)} /><span>Luluskan siswa tingkat akhir dan pindahkan ke Data Alumni</span></label>
      </>}
      {error && <div className="form-error span-two">{error}</div>}
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : record ? "Simpan Perubahan" : "Simpan Tahun"}</button></footer></form>
  </Modal>;
}

function AttendancePage({ students, records, year, academicYears, canAdd, busy, onAdd, onPreview, onEdit, onDelete, onDeleteMany, isAdmin }) {
    const [search, setSearch] = useState("");
    const [classFilter, setClassFilter] = useState("Semua kelas");
    const [semesterFilter, setSemesterFilter] = useState("Semua semester");
    const [statusFilter, setStatusFilter] = useState("Semua status");
    const [dateFilter, setDateFilter] = useState("");
    const [monthFilter, setMonthFilter] = useState("");
    const [rangeStart, setRangeStart] = useState("");
    const [rangeEnd, setRangeEnd] = useState("");
    const [sortOrder, setSortOrder] = useState("Terbaru");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [selectedIds, setSelectedIds] = useState(new Set());
    const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
    const selectedYear = academicYears.find((item) => item.tahun === year);
    const hasDateRange = Boolean(selectedYear && isValidAcademicYearRange(selectedYear.tanggalMulai, selectedYear.tanggalAkhir));
    const yearRecords = filterAttendanceByYear(records, year, academicYears);
    const resolveStudent = createStudentResolver(students);
    const classNameForRecord = (record) => record.kelas || resolveStudent(record)?.kelas || "";
    const semesterForRecord = (record) => {
      const savedSemester = String(record.semester || "");
      if (savedSemester.startsWith("Semester 1")) return "Semester 1";
      if (savedSemester.startsWith("Semester 2")) return "Semester 2";
      return attendanceSemesterForDate(record.tanggal);
    };
    useEffect(() => {
      setSelectedIds((current) => new Set([...current].filter((id) => yearRecords.some((record) => record.id === id))));
    }, [records, year]);
    const unmappedCount = hasDateRange
      ? records.filter((item) => !item.tahunPelajaran && !academicYearForDate(item.tanggal, academicYears)).length
      : 0;
    const classOptions = [...new Set(yearRecords.map(classNameForRecord).filter(Boolean))]
      .sort((left, right) => String(left).localeCompare(String(right), "id"));
    const activeFilters = Number(classFilter !== "Semua kelas")
      + Number(semesterFilter !== "Semua semester")
      + Number(statusFilter !== "Semua status")
      + Number(Boolean(dateFilter))
      + Number(Boolean(monthFilter))
      + Number(Boolean(rangeStart || rangeEnd));
    const filtered = yearRecords.filter((item) => `${recordStudentName(item, students)} ${classNameForRecord(item)} ${item.tanggal || ""} ${item.status || ""}`
      .toLowerCase().includes(search.toLowerCase())
      && (classFilter === "Semua kelas" || classNameForRecord(item) === classFilter)
      && (semesterFilter === "Semua semester" || semesterForRecord(item) === semesterFilter)
      && (statusFilter === "Semua status" || item.status === statusFilter)
      && (!dateFilter || item.tanggal === dateFilter)
      && (!monthFilter || String(item.tanggal || "").slice(0, 7) === monthFilter)
      && (!rangeStart || String(item.tanggal || "") >= rangeStart)
      && (!rangeEnd || String(item.tanggal || "") <= rangeEnd))
      .sort((left, right) => {
        const dateComparison = String(right.tanggal || "").localeCompare(String(left.tanggal || ""));
        if (dateComparison !== 0) return sortOrder === "Terbaru" ? dateComparison : -dateComparison;
        return compareClassThenName(left, right, classNameForRecord, (record) => recordStudentName(record, students));
      });
    const pagination = usePaginatedItems(filtered, JSON.stringify([year, search, classFilter, semesterFilter, statusFilter, dateFilter, monthFilter, rangeStart, rangeEnd, sortOrder]));
    const allFilteredSelected = pagination.items.length > 0 && pagination.items.every((item) => selectedIds.has(item.id));
    const someFilteredSelected = pagination.items.some((item) => selectedIds.has(item.id));
    const toggleAllFiltered = (checked) => setSelectedIds((current) => {
      const next = new Set(current);
      pagination.items.forEach((item) => checked ? next.add(item.id) : next.delete(item.id));
      return next;
    });
    const confirmDeleteSelected = async () => {
      if (await onDeleteMany([...selectedIds])) {
        setSelectedIds(new Set());
        setDeleteSelectedOpen(false);
      }
    };
    const statusCounts = ["Hadir", "Izin", "Sakit", "Alpa"].map((status) => ({
      status, count: filtered.filter((item) => item.status === status).length,
    }));
    const printFilters = [
      classFilter !== "Semua kelas" ? `Kelas: ${classFilter}` : "",
      semesterFilter !== "Semua semester" ? semesterFilter : "",
      statusFilter !== "Semua status" ? `Status: ${statusFilter}` : "",
      dateFilter ? `Tanggal: ${formatDateId(dateFilter)}` : "",
      monthFilter ? `Bulan: ${monthFilter}` : "",
      rangeStart || rangeEnd ? `Rentang: ${rangeStart ? formatDateId(rangeStart) : "…"} – ${rangeEnd ? formatDateId(rangeEnd) : "…"}`
        : "",
      search.trim() ? `Pencarian: ${search.trim()}` : "",
      `Urutkan: ${sortOrder}`,
    ].filter(Boolean);
    const resetFilters = () => {
      setClassFilter("Semua kelas");
      setSemesterFilter("Semua semester");
      setStatusFilter("Semua status");
      setDateFilter("");
      setMonthFilter("");
      setRangeStart("");
      setRangeEnd("");
    };
    return <><PageTitle eyebrow={`TAHUN PELAJARAN ${year}`} title="Absensi" description="Catat dan tinjau kehadiran siswa berdasarkan tanggal." action={<div className="page-actions"><button type="button" className="button button-quiet" onClick={() => window.print()}><Printer size={16} /> Cetak / Simpan PDF</button>{canAdd && <button className="button button-primary" onClick={onAdd}><Plus size={17} /> Catat Absensi</button>}</div>} />
      {!hasDateRange && <div className="inline-error" role="status">Rentang tanggal {year} belum diatur. Hanya absensi dengan penanda tahun pelajaran {year} yang ditampilkan.</div>}
      {unmappedCount > 0 && <div className="inline-error" role="status">{unmappedCount} absensi lama tidak dapat dipetakan ke tahun pelajaran karena tanggalnya di luar rentang yang tercatat.</div>}
      <div className="attendance-summary">{statusCounts.map(({ status, count }) => <article className="panel attendance-stat" key={status}><span>{status}</span><b>{count}</b></article>)}</div>
      <div className="panel page-panel"><div className="toolbar student-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Cari nama, kelas, tanggal, atau status..." value={search} onChange={(event) => setSearch(event.target.value)} /></div><button type="button" className={`button ${activeFilters ? "button-primary" : "button-quiet"} student-filter-toggle`} aria-expanded={filtersOpen} aria-controls="attendance-filter-fields" onClick={() => setFiltersOpen((open) => !open)}><Filter size={15} /> Filter{activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}</button>{activeFilters > 0 && <button type="button" className="button button-quiet button-small" onClick={resetFilters}>Reset filter</button>}<span className="result-count">{filtered.length} catatan</span></div>
        {filtersOpen && <div id="attendance-filter-fields" className="student-filter-fields attendance-filter-fields">
          <Field label="Kelas"><CustomSelect className="filter-select" value={classFilter} onChange={(event) => setClassFilter(event.target.value)} ariaLabel="Filter kelas absensi" options={["Semua kelas", ...classOptions]} /></Field>
          <Field label="Semester"><CustomSelect className="filter-select" value={semesterFilter} onChange={(event) => setSemesterFilter(event.target.value)} ariaLabel="Filter semester absensi" options={["Semua semester", "Semester 1", "Semester 2"]} /></Field>
          <Field label="Status kehadiran"><CustomSelect className="filter-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} ariaLabel="Filter status kehadiran" options={["Semua status", "Hadir", "Izin", "Sakit", "Alpa"]} /></Field>
          <Field label="Tanggal"><DatePicker ariaLabel="Filter tanggal absensi" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} /></Field>
          <Field label="Bulan"><MonthPicker value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)} ariaLabel="Filter bulan absensi" /></Field>
          <Field label="Rentang mulai"><DatePicker ariaLabel="Tanggal mulai rentang absensi" value={rangeStart} onChange={(event) => setRangeStart(event.target.value)} /></Field>
          <Field label="Rentang akhir"><DatePicker ariaLabel="Tanggal akhir rentang absensi" value={rangeEnd} onChange={(event) => setRangeEnd(event.target.value)} /></Field>
          <Field label="Urutkan"><CustomSelect className="filter-select" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} ariaLabel="Urutkan absensi" options={["Terbaru", "Terlama"]} /></Field>
        </div>}
        <div className="table-scroll"><table className="data-table full-table"><thead><tr>{isAdmin && <th className="selection-column"><input type="checkbox" aria-label="Pilih semua absensi di halaman ini" checked={allFilteredSelected} ref={(element) => { if (element) element.indeterminate = someFilteredSelected && !allFilteredSelected; }} onChange={(event) => toggleAllFiltered(event.target.checked)} disabled={!pagination.items.length || busy} /></th>}<th>Tanggal</th><th>Kelas</th><th>Nama Siswa</th><th>Status Kehadiran</th><th>Aksi</th></tr></thead><tbody>{pagination.items.map((item) => <tr key={item.id}>{isAdmin && <td className="selection-column"><input type="checkbox" aria-label={`Pilih absensi ${recordStudentName(item, students)} tanggal ${formatDateId(item.tanggal)}`} checked={selectedIds.has(item.id)} onChange={(event) => setSelectedIds((current) => {
          const next = new Set(current);
          if (event.target.checked) next.add(item.id);
          else next.delete(item.id);
          return next;
        })} disabled={busy} /></td>}<td>{formatDateId(item.tanggal)}</td><td><span className="class-tag">{item.kelas || resolveStudentForRecord(item, students)?.kelas || "—"}</span></td><td><b>{recordStudentName(item, students)}</b></td><td><span className={`status-tag ${item.status === "Hadir" ? "status-ok" : "status-warn"}`}>{item.status || "Belum ditentukan"}</span></td><td><div className="row-actions"><button className="row-icon" title="Pratinjau absensi" aria-label={`Pratinjau absensi ${recordStudentName(item, students)}`} onClick={() => onPreview(item)}><Eye size={15} /></button><button className="row-icon" title="Edit absensi" onClick={() => onEdit(item)}><Pencil size={15} /></button>{isAdmin && <button className="row-icon danger-icon" title="Hapus absensi" onClick={() => onDelete(item)}><Trash2 size={15} /></button>}</div></td></tr>)}</tbody></table>
          {!filtered.length && <EmptyState text={records.length ? "Tidak ada absensi yang cocok dengan pencarian." : "Belum ada data absensi."} action={!records.length ? "+ Catat Absensi" : null} onClick={onAdd} />}
        </div>
        <Pagination total={filtered.length} itemLabel="catatan absensi" page={pagination.page} pageCount={pagination.pageCount} pageSize={pagination.pageSize} startIndex={pagination.startIndex} onPageChange={pagination.setPage} />
      </div>
      {isAdmin && selectedIds.size > 0 && <div className="bulk-selection-bar" role="region" aria-label="Aksi absensi terpilih"><span><b>{selectedIds.size}</b> absensi dipilih</span>{selectedIds.size > 200 && <small>Pilih maksimal 200 absensi sekali hapus.</small>}<button className="button button-danger button-small" onClick={() => setDeleteSelectedOpen(true)} disabled={busy || selectedIds.size > 200}><Trash2 size={15} /> Hapus Terpilih</button><button className="bulk-clear-button" onClick={() => setSelectedIds(new Set())} disabled={busy}>Batal pilih</button></div>}
      {deleteSelectedOpen && <ConfirmModal title="Pindahkan absensi terpilih?" text={`Sebanyak ${selectedIds.size} catatan absensi akan dipindahkan ke kotak sampah dan masih dapat dipulihkan dari Pengaturan.`} onCancel={() => setDeleteSelectedOpen(false)} onConfirm={confirmDeleteSelected} busy={busy} confirmLabel="Pindahkan" />}
      {createPortal(<AttendancePrintDocument records={filtered} students={students} year={year} filters={printFilters} />, document.body)}
    </>;
}

function AttendancePrintDocument({ records, students, year, filters }) {
  return <article className="attendance-print-document">
    <h1>Rekap Absensi Siswa</h1>
    <p>Tahun Pelajaran {year}</p>
    <p>Filter: {filters.length ? filters.join(" · ") : "Semua data"}</p>
    <p>Jumlah catatan: {records.length}</p>
    {records.length
      ? <table className="data-table attendance-print-table">
        <thead><tr><th>No.</th><th>Tanggal</th><th>Kelas</th><th>Nama Siswa</th><th>Status Kehadiran</th></tr></thead>
        <tbody>{records.map((record, index) => <tr key={record.id}>
          <td>{index + 1}</td>
          <td>{formatDateId(record.tanggal)}</td>
          <td>{record.kelas || resolveStudentForRecord(record, students)?.kelas || "—"}</td>
          <td>{recordStudentName(record, students)}</td>
          <td>{record.status || "Belum ditentukan"}</td>
        </tr>)}</tbody>
      </table>
      : <p>Tidak ada catatan absensi untuk filter ini.</p>}
  </article>;
}

function BookPage({ students, selected, setSelectedId, grades, photos, classes, homeroomUsers = [], year, schoolIdentity, onEdit }) {
  const [query, setQuery] = useState("");
  const [selectedDetail, setSelectedDetail] = useState(selected?.id || "");
  const list = students.filter((item) => `${item.nama} ${item.nis}`.toLowerCase().includes(query.toLowerCase()))
    .sort(compareClassThenName);
  const record = students.find((item) => item.id === selectedDetail)
    || students.find((item) => item.id === selected?.id)
    || students[0]
    || null;
  useEffect(() => {
    if (!students.some((item) => item.id === selectedDetail)) setSelectedDetail(record?.id || "");
  }, [students, selectedDetail, record?.id]);
  const recordGrades = grades.filter((item) => recordBelongsToStudent(item, record, students));
  const recordPhotos = photos.filter((item) => recordBelongsToStudent(item, record, students));
  const { optionalGroups, printSections } = createStudentBookPrintSections(record);
  return <>
    <PageTitle eyebrow="ARSIP AKADEMIK" title="Buku Induk Siswa" description="Ringkasan riwayat identitas, nilai, dan dokumentasi siswa."
      action={record && <button type="button" className="button button-primary" onClick={() => window.print()}><Printer size={16} /> Cetak / Simpan PDF</button>} />
    <div className="book-layout"><aside className="panel student-list-panel"><div className="search-field"><Search size={15} /><input placeholder="Cari siswa..." value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="student-list">{list.map((item) => <button key={item.id} className={`student-list-item ${record?.id === item.id ? "selected" : ""}`} onClick={() => { setSelectedDetail(item.id); setSelectedId(item.id); }}><div className="avatar">{item.nama?.slice(0, 1)}</div><span><b>{item.nama}</b><small>NIS {item.nis || "—"} · {item.kelas}</small></span><ChevronRight size={15} /></button>)}</div></aside>
      {record ? <div className="book-record"><article className="panel book-profile"><div className="book-profile-head"><div className="profile-photo">{record.fotoProfil ? <img src={record.fotoProfil} alt="" /> : <UserRound size={31} />}</div><div><h2>{record.nama}</h2><span className="muted">NIS {record.nis || "—"} · Kelas {record.kelas || "—"}</span></div><button className="button button-quiet button-small edit-book" onClick={() => onEdit(record)}><Pencil size={14} /> Edit Profil</button></div>
        {printSections.map((section) => <section className="book-detail-section" key={section.title}><PanelHeading title={section.title} /><div className="detail-grid">{section.fields.map((field) => <Detail key={field.key || field.label} label={field.label} value={field.value} />)}</div></section>)}
      </article>
        <article className="panel"><PanelHeading title="Riwayat Nilai" /><div className="table-scroll"><table className="data-table"><thead><tr><th>Semester</th><th>Mata Pelajaran</th><th>Jenis</th><th>Nilai</th></tr></thead><tbody>{recordGrades.map((item) => <tr key={item.id}><td>{displaySemester(item.semester)}</td><td>{item.mata_pelajaran}</td><td>{item.jenis_nilai || "Ujian Semester"}</td><td><span className="score-pill">{formatNumber(item.nilai)}</span></td></tr>)}</tbody></table>{!recordGrades.length && <div className="empty-inline">Belum ada data nilai pada periode ini.</div>}</div></article>
        <article className="panel"><PanelHeading title="Arsip Foto Semester" /><div className="archive-photo-grid">{recordPhotos.map((item) => <PhotoAnchor key={item.id} photo={item} className="archive-photo"><PhotoImage photo={item} alt={`Foto ${record.nama}`} /><b>{displaySemester(item.semester)}</b><small>{item.tahunPelajaran || "Tahun pelajaran"}</small></PhotoAnchor>)}</div>{!recordPhotos.length && <div className="empty-inline">Belum ada foto tersimpan untuk periode ini.</div>}</article>
      </div> : <div className="panel empty-book"><EmptyState text={`Belum ada data siswa untuk tahun pelajaran ${year}.`} /></div>}
    </div>
    {record && createPortal(<StudentBookPrintDocument record={record} year={year} schoolIdentity={schoolIdentity} sections={printSections} grades={recordGrades} students={students} classes={classes} homeroomUsers={homeroomUsers} />, document.body)}
  </>;
}

function createStudentBookPrintSections(record) {
  const optionalGroups = OPTIONAL_STUDENT_FIELD_GROUPS.map((group) => ({
    ...group,
    fields: group.fields.map((field) => ({
      ...field,
      value: field.key === "tanggal_lahir" && record?.[field.key]
        ? formatDateId(record[field.key])
        : record?.[field.key],
    })),
  }));
  const personalFields = record ? [
    { label: "NIS", value: record.nis },
    { label: "Nama lengkap", value: record.nama },
    { label: "Kelas", value: record.kelas },
    { label: "Jenis kelamin", value: record.jenis_kelamin },
    { label: "Tempat lahir", value: record.tempat_lahir },
    { label: "Tanggal lahir", value: record.tanggal_lahir ? formatDateId(record.tanggal_lahir) : "" },
    { label: "Status data", value: isStudentComplete(record) ? "Lengkap" : "Belum Lengkap" },
    ...optionalGroups[0].fields.map(({ key, label, value }) => ({ key, label, value })),
  ] : [];
  const printSections = record ? [
    { title: "A. KETERANGAN PRIBADI", fields: personalFields },
    ...optionalGroups.slice(1).map((group, index) => ({
      title: `${String.fromCharCode(66 + index)}. ${group.title.toLocaleUpperCase("id")}`,
      fields: group.fields,
    })),
  ] : [];
  return { optionalGroups, printSections };
}

function StudentBookPrintDocument({ record, year, schoolIdentity, sections, grades = [], students = [], classes = [], homeroomUsers = [] }) {
  const examGrades = getStudentSemesterExamGrades(record, grades, students, year);
  const totalScore = examGrades.reduce((total, grade) => total + Number(grade.nilai), 0);
  const averageScore = examGrades.length ? totalScore / examGrades.length : 0;
  const normalizedClassName = String(record.kelas || "").trim();
  const assignedHomerooms = homeroomUsers.filter((user) => {
    if (user.deletedAt || user.aktif !== true || String(user.role || "").trim().toLocaleLowerCase("id-ID") !== "guru") return false;
    const assignedClasses = Array.isArray(user.kelasIds) ? user.kelasIds : user.kelas ? [user.kelas] : [];
    return assignedClasses.length === 1 && String(assignedClasses[0] || "").trim() === normalizedClassName;
  });
  const homeroomTeacher = assignedHomerooms.length === 1
    ? String(assignedHomerooms[0].nama || "").trim()
    : assignedHomerooms.length > 1 ? "Konflik: beberapa Wali Kelas"
      : (classes.find((item) => String(item.nama || "").trim() === normalizedClassName)?.waliKelas || "");
  return <article className="book-print-document">
    <h1 className="book-print-title">DATA LEMBAR BUKU INDUK SISWA</h1>
    <div className="book-print-heading-fields">
      <BookPrintField label="Nama Lengkap Siswa" value={record.nama} />
      <BookPrintField label="Nomor Induk Siswa (NIS / NISN)" value={`${record.nis || ""} / ${record.nisn || ""}`} />
      <BookPrintField label="Nama / Jenis Sekolah" value={`${schoolIdentity.namaSekolah || ""} (${schoolIdentity.jenjangPendidikan || ""})`} />
      <BookPrintField label="Kelas / Rombel" value={record.kelas} />
      <BookPrintField label="Alamat Sekolah" value={schoolIdentity.alamat} />
      <BookPrintField label="Tahun Pelajaran" value={year} />
    </div>
    {sections.map((section) => <section className="book-print-section" key={section.title}>
      <h2>{section.title}</h2>
      <div>{section.fields.map((field) => <BookPrintField key={field.key || field.label} label={field.label} value={field.value} />)}</div>
    </section>)}
    <section className="book-print-exam-section">
      <h2>Nilai Ujian Tahun Pelajaran {year}</h2>
      <h3>Semester 1</h3>
      {examGrades.length > 0
        ? <table className="book-print-exam-table">
          <thead><tr><th>No</th><th>Nama Mapel</th><th>Nilai</th></tr></thead>
          <tbody>{examGrades.map((grade, index) => <tr key={grade.id || `${grade.mata_pelajaran}-${index}`}>
            <td>{index + 1}</td><td>{String(grade.mata_pelajaran || "").trim()}</td><td>{formatScore(grade.nilai)}</td>
          </tr>)}</tbody>
          <tfoot>
            <tr><th colSpan="2">Total Nilai</th><th>{formatScore(totalScore)}</th></tr>
            <tr><th colSpan="2">Nilai Rata-Rata</th><th>{formatScore(averageScore)}</th></tr>
          </tfoot>
        </table>
        : <p>Tidak ada nilai ujian yang telah terisi.</p>}
      <div className="book-print-signatures">
        <div><span>Wali Kelas</span><b>{homeroomTeacher}</b></div>
        <div><span>Kepala Sekolah</span><b>{schoolIdentity.namaKepalaSekolah || ""}</b></div>
      </div>
    </section>
  </article>;
}

function GradesPage({ students, grades, year, busy, onAdd, onSubjects, onPreview, onEdit, onDelete, onDeleteMany, isAdmin }) {
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("Semua kelas");
  const [semester, setSemester] = useState("Semua semester");
  const [subjectFilter, setSubjectFilter] = useState("Semua mata pelajaran");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  const resolveStudent = createStudentResolver(students);
  useEffect(() => {
    setSelectedIds((current) => new Set([...current].filter((id) => grades.some((grade) => grade.id === id))));
  }, [grades]);
  const classOptions = [...new Set(grades.map((item) => item.kelas || resolveStudent(item)?.kelas).filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const subjectOptions = [...new Set(grades.map((item) => item.mata_pelajaran).filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const activeFilters = Number(classFilter !== "Semua kelas") + Number(semester !== "Semua semester")
    + Number(subjectFilter !== "Semua mata pelajaran");
  const filtered = grades.filter((item) => {
    const student = resolveStudent(item);
    const className = item.kelas || student?.kelas || "";
    return `${student?.nama || item.siswa || "—"} ${className} ${item.mata_pelajaran} ${item.jenis_nilai || ""}`
      .toLowerCase().includes(search.toLowerCase())
      && (classFilter === "Semua kelas" || className === classFilter)
      && (semester === "Semua semester" || item.semester?.startsWith(semester))
      && (subjectFilter === "Semua mata pelajaran" || item.mata_pelajaran === subjectFilter);
  }).sort((left, right) => compareClassThenName(
    left,
    right,
    (record) => record.kelas || resolveStudent(record)?.kelas || "",
    (record) => resolveStudent(record)?.nama || record.siswa || "",
  ) || String(left.semester || "").localeCompare(String(right.semester || ""), "id")
    || String(left.mata_pelajaran || "").localeCompare(String(right.mata_pelajaran || ""), "id"));
  const pagination = usePaginatedItems(filtered, JSON.stringify([year, search, classFilter, semester, subjectFilter]));
  const allFilteredSelected = pagination.items.length > 0 && pagination.items.every((item) => selectedIds.has(item.id));
  const someFilteredSelected = pagination.items.some((item) => selectedIds.has(item.id));
  const toggleAllFiltered = (checked) => setSelectedIds((current) => {
    const next = new Set(current);
    pagination.items.forEach((item) => checked ? next.add(item.id) : next.delete(item.id));
    return next;
  });
  const confirmDeleteSelected = async () => {
    if (await onDeleteMany([...selectedIds])) {
      setSelectedIds(new Set());
      setDeleteSelectedOpen(false);
    }
  };
  const exportFilteredExcel = async () => {
    try {
      const rows = [["Nama Siswa", "Kelas", "Mata Pelajaran", "Nilai", "Semester"]];
      filtered.forEach((item) => {
        const student = resolveStudent(item);
        rows.push([
          student?.nama || item.siswa || "",
          item.kelas || student?.kelas || "",
          item.mata_pelajaran || "",
          String(item.nilai ?? ""),
          item.semester || "",
        ]);
      });
      const { createExcelBuffer } = await import("./excel.js");
      downloadExcelBuffer(`nilai-ujian-${safeArchiveName(year)}.xlsx`, await createExcelBuffer(rows, "Nilai Ujian"));
    } catch (error) {
      window.alert(`Ekspor Excel gagal: ${getError(error)}`);
    }
  };
  return <>
    <PageTitle eyebrow={`TAHUN PELAJARAN ${year}`} title="Nilai Ujian" description="Input dan tinjau nilai ujian mata pelajaran per siswa dan semester." action={<div className="page-actions"><button className="button button-quiet" onClick={exportFilteredExcel} disabled={!filtered.length}><ArrowDownToLine size={16} /> Excel</button><button className="button button-quiet" onClick={() => window.print()} disabled={!filtered.length}><Printer size={16} /> PDF</button><button className="button button-quiet" onClick={onSubjects}><GraduationCap size={16} /> Mata Pelajaran</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Input Nilai</button></div>} />
    <div className="panel page-panel"><div className="toolbar student-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Cari siswa atau mata pelajaran..." value={search} onChange={(event) => setSearch(event.target.value)} /></div><button type="button" className={`button ${activeFilters ? "button-primary" : "button-quiet"} student-filter-toggle`} aria-expanded={filtersOpen} aria-controls="grade-filter-fields" onClick={() => setFiltersOpen((open) => !open)}><Filter size={15} /> Filter{activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}</button><span className="result-count">{filtered.length} nilai</span></div>
      {filtersOpen && <div id="grade-filter-fields" className="student-filter-fields">
        <Field label="Kelas"><CustomSelect className="filter-select" value={classFilter} onChange={(event) => setClassFilter(event.target.value)} ariaLabel="Filter kelas nilai" options={["Semua kelas", ...classOptions]} /></Field>
        <Field label="Semester"><CustomSelect className="filter-select" value={semester} onChange={(event) => setSemester(event.target.value)} ariaLabel="Filter semester nilai" options={["Semua semester", "Semester 1", "Semester 2"]} /></Field>
        <Field label="Mata pelajaran"><CustomSelect className="filter-select subject-filter-select" value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)} ariaLabel="Filter mata pelajaran nilai" options={["Semua mata pelajaran", ...subjectOptions]} /></Field>
        {activeFilters > 0 && <button type="button" className="button button-quiet button-small clear-student-filters" onClick={() => { setClassFilter("Semua kelas"); setSemester("Semua semester"); setSubjectFilter("Semua mata pelajaran"); }}>Reset filter</button>}
      </div>}
      <div className="table-scroll"><table className="data-table full-table"><thead><tr>{isAdmin && <th className="selection-column"><input type="checkbox" aria-label="Pilih semua nilai di halaman ini" checked={allFilteredSelected} ref={(element) => { if (element) element.indeterminate = someFilteredSelected && !allFilteredSelected; }} onChange={(event) => toggleAllFiltered(event.target.checked)} disabled={!pagination.items.length || busy} /></th>}<th>Nama Siswa</th><th>Kelas</th><th>Mata Pelajaran</th><th>Nilai</th><th>Semester</th><th>Aksi</th></tr></thead><tbody>{pagination.items.map((item) => {
        const student = resolveStudent(item);
        return <tr key={item.id}>{isAdmin && <td className="selection-column"><input type="checkbox" aria-label={`Pilih nilai ${item.mata_pelajaran} untuk ${student?.nama || item.siswa || "siswa"}`} checked={selectedIds.has(item.id)} onChange={(event) => setSelectedIds((current) => {
          const next = new Set(current);
          if (event.target.checked) next.add(item.id);
          else next.delete(item.id);
          return next;
        })} disabled={busy} /></td>}<td><b>{student?.nama || item.siswa || "—"}</b></td><td><span className="class-tag">{item.kelas || student?.kelas || "—"}</span></td><td>{item.mata_pelajaran}</td><td><span className="score-pill">{formatNumber(item.nilai)}</span></td><td>{item.semester}</td><td><div className="row-actions"><button className="row-icon" onClick={() => onPreview(item)} title="Pratinjau nilai" aria-label={`Pratinjau nilai ${item.mata_pelajaran}`}><Eye size={15} /></button><button className="row-icon" onClick={() => onEdit(item)} title="Edit"><Pencil size={15} /></button>{isAdmin && <button className="row-icon danger-icon" onClick={() => onDelete(item)} title="Hapus"><Trash2 size={15} /></button>}</div></td></tr>;
      })}</tbody></table>{!filtered.length && <EmptyState text="Nilai untuk filter ini belum tersedia." action="+ Input Nilai" onClick={onAdd} />}</div>
      <Pagination total={filtered.length} itemLabel="nilai" page={pagination.page} pageCount={pagination.pageCount} pageSize={pagination.pageSize} startIndex={pagination.startIndex} onPageChange={pagination.setPage} />
    </div>
    {isAdmin && selectedIds.size > 0 && <div className="bulk-selection-bar" role="region" aria-label="Aksi nilai terpilih"><span><b>{selectedIds.size}</b> nilai dipilih</span>{selectedIds.size > 200 && <small>Pilih maksimal 200 nilai sekali hapus.</small>}<button className="button button-danger button-small" onClick={() => setDeleteSelectedOpen(true)} disabled={busy || selectedIds.size > 200}><Trash2 size={15} /> Hapus Terpilih</button><button className="bulk-clear-button" onClick={() => setSelectedIds(new Set())} disabled={busy}>Batal pilih</button></div>}
    {deleteSelectedOpen && <ConfirmModal title="Pindahkan nilai terpilih?" text={`Sebanyak ${selectedIds.size} nilai akan dipindahkan ke kotak sampah dan dapat dipulihkan dari Pengaturan.`} onCancel={() => setDeleteSelectedOpen(false)} onConfirm={confirmDeleteSelected} busy={busy} confirmLabel="Pindahkan" />}
    {createPortal(<GradePrintDocument records={filtered} students={students} resolveStudent={resolveStudent} year={year} />, document.body)}
  </>;
}

function GradePrintDocument({ records, students, resolveStudent, year }) {
  return <article className="grade-print-document">
    <h1>Data Nilai Ujian</h1>
    <p>Tahun Pelajaran {year}</p>
    <table className="data-table grade-print-table">
      <thead><tr><th>No</th><th>Nama Siswa</th><th>Kelas</th><th>Mata Pelajaran</th><th>Nilai</th><th>Semester</th></tr></thead>
      <tbody>{records.map((item, index) => {
        const student = resolveStudent(item);
        return <tr key={item.id}><td>{index + 1}</td><td>{student?.nama || item.siswa || "—"}</td><td>{item.kelas || student?.kelas || "—"}</td><td>{item.mata_pelajaran}</td><td>{formatNumber(item.nilai)}</td><td>{item.semester}</td></tr>;
      })}</tbody>
    </table>
  </article>;
}

function PhotosPage({ students, alumni, photos, year, busy, onManageStudents, onDelete, onDeleteMany, onPhotoPreview, isAdmin }) {
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState("Semua kelas");
  const [semesterFilter, setSemesterFilter] = useState("Semua semester");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [deleteSelectedOpen, setDeleteSelectedOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const visiblePhotos = excludeTransferredExitedAndAlumniPhotos(photos, students, alumni);
  const getPhotoClass = (photo) => photo.kelas || resolveStudentForRecord(photo, students)?.kelas || "";
  const classOptions = [...new Set(visiblePhotos
    .map(getPhotoClass)
    .filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const activeFilters = Number(classFilter !== "Semua kelas") + Number(semesterFilter !== "Semua semester");
  const filtered = visiblePhotos.filter((item) => {
    const owner = resolveStudentForRecord(item, students);
    return `${owner?.nama || item.siswa || "—"}`.toLowerCase().includes(query.toLowerCase())
      && (classFilter === "Semua kelas" || (item.kelas || owner?.kelas) === classFilter)
      && (semesterFilter === "Semua semester" || item.semester?.startsWith(semesterFilter));
  }).sort((left, right) => compareClassThenName(
    left,
    right,
    getPhotoClass,
    (photo) => recordStudentName(photo, students),
  ) || String(right.tahunPelajaran || "").localeCompare(String(left.tahunPelajaran || ""))
    || String(right.semester || "").localeCompare(String(left.semester || "")));
  const pagination = usePaginatedItems(filtered, JSON.stringify([year, query, classFilter, semesterFilter]));
  const filteredKey = filtered.map((photo) => photo.id).join("|");
  useEffect(() => {
    setSelectedIds((current) => new Set([...current].filter((id) => filtered.some((photo) => photo.id === id))));
  }, [filteredKey]);
  const allFilteredSelected = filtered.length > 0 && filtered.every((photo) => selectedIds.has(photo.id));
  const someFilteredSelected = filtered.some((photo) => selectedIds.has(photo.id));
  const toggleAllFiltered = (checked) => setSelectedIds((current) => {
    const next = new Set(current);
    filtered.forEach((photo) => checked ? next.add(photo.id) : next.delete(photo.id));
    return next;
  });
  const selectedPhotos = filtered.filter((photo) => selectedIds.has(photo.id));
  const downloadSelected = async () => {
    if (!selectedPhotos.length) return;
    setDownloading(true);
    setBulkError("");
    try {
      if (selectedPhotos.length === 1) {
        const photo = selectedPhotos[0];
        const blob = await getPhotoBlobForDownload(photo);
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `${safeArchiveName(recordStudentName(photo, students))}-${safeArchiveName(photo.semester || "foto")}.${photoFileExtension(blob.type)}`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const archive = new JSZip();
        const usedNames = new Map();
        for (let index = 0; index < selectedPhotos.length; index += 1) {
          const photo = selectedPhotos[index];
          const blob = await getPhotoBlobForDownload(photo);
          const baseName = `${safeArchiveName(recordStudentName(photo, students))} - ${safeArchiveName(photo.semester || "Foto")}`;
          const duplicateCount = usedNames.get(baseName) || 0;
          usedNames.set(baseName, duplicateCount + 1);
          archive.file(`${baseName}${duplicateCount ? ` (${duplicateCount + 1})` : ""}.${photoFileExtension(blob.type)}`, blob);
        }
        const content = await archive.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
        const url = URL.createObjectURL(content);
        const link = document.createElement("a");
        link.href = url;
        link.download = `foto-terpilih-${safeArchiveName(year)}.zip`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      setBulkError(getError(error));
    } finally {
      setDownloading(false);
    }
  };
  const confirmDeleteSelected = async () => {
    if (await onDeleteMany([...selectedIds])) {
      setSelectedIds(new Set());
      setDeleteSelectedOpen(false);
    }
  };
  return <><PageTitle eyebrow="DOKUMENTASI SISWA" title="Foto Semester" description="Simpan foto perkembangan siswa per semester dalam arsip digital." action={<div className="page-actions"><button type="button" className="button button-quiet" onClick={() => setDownloadOpen(true)}><ArrowDownToLine size={16} /> Unduh Foto ZIP</button><button type="button" className="button button-primary" onClick={onManageStudents}><Users size={16} /> Buka Data Siswa</button></div>} />
    <div className="panel page-panel"><div className="toolbar student-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Cari nama siswa..." value={query} onChange={(event) => setQuery(event.target.value)} /></div><button type="button" className={`button ${activeFilters ? "button-primary" : "button-quiet"} student-filter-toggle`} aria-expanded={filtersOpen} aria-controls="photo-filter-fields" onClick={() => setFiltersOpen((open) => !open)}><Filter size={15} /> Filter{activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}</button><span className="result-count">{filtered.length} foto</span></div>
      {filtersOpen && <div id="photo-filter-fields" className="student-filter-fields">
        <Field label="Kelas"><CustomSelect className="filter-select" value={classFilter} onChange={(event) => setClassFilter(event.target.value)} ariaLabel="Filter kelas foto" options={["Semua kelas", ...classOptions]} /></Field>
        <Field label="Semester"><CustomSelect className="filter-select" value={semesterFilter} onChange={(event) => setSemesterFilter(event.target.value)} ariaLabel="Filter semester foto" options={["Semua semester", "Semester 1", "Semester 2"]} /></Field>
        {activeFilters > 0 && <button type="button" className="button button-quiet button-small clear-student-filters" onClick={() => { setClassFilter("Semua kelas"); setSemesterFilter("Semua semester"); }}>Reset filter</button>}
      </div>}
      {filtered.length ? <div className="photo-grid">{pagination.items.map((item) => <article className={`photo-card ${selectedIds.has(item.id) ? "photo-card-selected" : ""}`} key={item.id}>
        <label className="photo-card-checkbox"><input type="checkbox" aria-label={`Pilih foto ${recordStudentName(item, students)} ${displaySemester(item.semester)}`} checked={selectedIds.has(item.id)} onChange={(event) => setSelectedIds((current) => {
          const next = new Set(current);
          if (event.target.checked) next.add(item.id);
          else next.delete(item.id);
          return next;
        })} /></label>
        <button type="button" className="photo-card-image photo-card-preview-button" onClick={() => onPhotoPreview(item)}><PhotoImage photo={item} alt={`Foto ${recordStudentName(item, students)}`} fallback={<Album size={27} />} /></button><div className="photo-card-copy"><div><b>{recordStudentName(item, students)} <span className="photo-class-name">· {getPhotoClass(item) || "—"}</span></b><span>{displaySemester(item.semester)} · {item.tahunPelajaran || "—"}</span></div><div className="row-actions"><button type="button" className="row-icon" title="Lihat foto" onClick={() => onPhotoPreview(item)}><Eye size={15} /></button>{isAdmin && <button className="row-icon danger-icon" onClick={() => onDelete(item)} title="Hapus"><Trash2 size={15} /></button>}</div></div></article>)}</div> : <EmptyState text="Belum ada foto untuk tahun pelajaran ini." action="+ Buka Data Siswa" onClick={onManageStudents} />}
      <Pagination total={filtered.length} itemLabel="foto" page={pagination.page} pageCount={pagination.pageCount} pageSize={pagination.pageSize} startIndex={pagination.startIndex} onPageChange={pagination.setPage} />
    </div>
    {filtered.length > 0 && <label className="photo-select-all"><input type="checkbox" checked={allFilteredSelected} ref={(element) => { if (element) element.indeterminate = someFilteredSelected && !allFilteredSelected; }} onChange={(event) => toggleAllFiltered(event.target.checked)} /> Pilih semua</label>}
    {selectedIds.size > 0 && <div className="bulk-selection-bar photo-bulk-bar" role="region" aria-label="Aksi foto terpilih"><span><b>{selectedIds.size}</b> foto dipilih</span><button type="button" className="button button-quiet button-small" disabled={downloading} onClick={toggleAllFiltered.bind(null, true)}><Check size={15} /> Pilih semua</button><button type="button" className="button button-primary button-small" disabled={downloading} onClick={downloadSelected}><ArrowDownToLine size={15} /> Unduh terpilih</button>{isAdmin && <button type="button" className="button button-danger button-small" onClick={() => setDeleteSelectedOpen(true)}><Trash2 size={15} /> Hapus terpilih</button>}<button type="button" className="bulk-clear-button" onClick={() => setSelectedIds(new Set())}>Batal</button></div>}
    {bulkError && <div className="inline-error">{bulkError}</div>}
    {deleteSelectedOpen && <ConfirmModal title="Hapus foto terpilih?" text={`Sebanyak ${selectedIds.size} foto akan dipindahkan ke kotak sampah.`} onCancel={() => setDeleteSelectedOpen(false)} onConfirm={confirmDeleteSelected} busy={busy} confirmLabel="Hapus Terpilih" />}
    {downloadOpen && <PhotoZipDownloadModal photos={visiblePhotos} students={students} year={year} onClose={() => setDownloadOpen(false)} />}
  </>;
}

function PhotoZipDownloadModal({ photos, students, year, onClose }) {
  const [className, setClassName] = useState("");
  const [semester, setSemester] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const getPhotoClass = (photo) => photo.kelas || resolveStudentForRecord(photo, students)?.kelas || "";
  const classOptions = [...new Set(photos.map(getPhotoClass).filter(Boolean))]
    .sort((left, right) => String(left).localeCompare(String(right), "id"));
  const matchingPhotos = photos.filter((photo) => getPhotoClass(photo) === className
    && Boolean(semester)
    && photo.semester?.startsWith(semester))
    .sort((left, right) => compareClassThenName(left, right, getPhotoClass, (photo) => recordStudentName(photo, students)));

  const downloadArchive = async () => {
    if (!matchingPhotos.length) return;
    setDownloading(true);
    setError("");
    setSuccess("");
    try {
      const archive = new JSZip();
      const usedNames = new Map();
      for (let index = 0; index < matchingPhotos.length; index += 1) {
        const photo = matchingPhotos[index];
        const blob = await getPhotoBlobForDownload(photo);
        const student = resolveStudentForRecord(photo, students);
        const studentName = safeArchiveName(student?.nama || photo.siswa || `Siswa-${index + 1}`);
        const baseName = `${studentName} - ${semester}`;
        const duplicateCount = usedNames.get(baseName) || 0;
        usedNames.set(baseName, duplicateCount + 1);
        const extension = photoFileExtension(blob.type);
        const duplicateSuffix = duplicateCount ? ` (${duplicateCount + 1})` : "";
        archive.file(`${baseName}${duplicateSuffix}.${extension}`, blob);
      }

      const content = await archive.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });
      const downloadUrl = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `Foto-${safeArchiveName(className)}-${safeArchiveName(semester)}-${safeArchiveName(year)}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setSuccess(`File ZIP berisi ${matchingPhotos.length} foto berhasil dibuat.`);
    } catch (downloadError) {
      setError(`Unduhan ZIP gagal: ${getError(downloadError)}`);
    } finally {
      setDownloading(false);
    }
  };

  return <Modal title="Unduh Foto Semester" onClose={onClose}>
    <div className="modal-body form-grid photo-download-form">
      <Field label="Kelas" required>
        <CustomSelect className="field" value={className} onChange={(event) => { setClassName(event.target.value); setSuccess(""); }} required ariaLabel="Pilih kelas untuk unduh foto" placeholder="Pilih kelas" options={[{ value: "", label: "Pilih kelas", disabled: true }, ...classOptions]} />
      </Field>
      <Field label="Semester" required>
        <CustomSelect className="field" value={semester} onChange={(event) => { setSemester(event.target.value); setSuccess(""); }} required ariaLabel="Pilih semester untuk unduh foto" placeholder="Pilih semester" options={[{ value: "", label: "Pilih semester", disabled: true }, "Semester 1", "Semester 2"]} />
      </Field>
      {className && semester && <p className="photo-download-count">{matchingPhotos.length} foto tersedia untuk {className} · {semester} · {year}.</p>}
      {error && <div className="form-error span-two">{error}</div>}
      {success && <div className="photo-download-success span-two" role="status">{success}</div>}
    </div>
    <footer className="modal-foot">
      <button type="button" className="button button-quiet" onClick={onClose} disabled={downloading}>Tutup</button>
      <button type="button" className="button button-primary" onClick={downloadArchive} disabled={downloading || !matchingPhotos.length}>
        <ArrowDownToLine size={16} /> {downloading ? "Menyiapkan ZIP..." : "Unduh ZIP"}
      </button>
    </footer>
  </Modal>;
}

async function getPhotoBlobForDownload(photo) {
  if (photo.storageProvider === "r2") {
    return photoStorageBlobRequest("download", { photoId: photo.id });
  }
  if (photo.storagePath) {
    if (!storage) throw new Error("Firebase Storage belum dikonfigurasi untuk foto ini.");
    return getBlob(ref(storage, photo.storagePath));
  }
  if (isExternalPhotoUrl(photo.url)) {
    const response = await fetch(photo.url);
    if (!response.ok) throw new Error(`Foto gagal diunduh (HTTP ${response.status}).`);
    return response.blob();
  }
  throw new Error("Foto tidak memiliki berkas sumber yang dapat diunduh.");
}

function safeArchiveName(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100) || "Foto";
}

function photoFileExtension(contentType) {
  const extension = String(contentType || "").split("/")[1]?.toLowerCase().split(";")[0];
  if (extension === "jpeg" || extension === "jpg") return "jpg";
  if (["png", "webp", "gif"].includes(extension)) return extension;
  return "jpg";
}

function ReportsPage({ students, allStudents, subjects, grades, attendance, events, year, isAdmin, onDeleteMovements, onExportError }) {
  const [activeTab, setActiveTab] = useState("summary");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("Semua kelas");
  const [statusFilter, setStatusFilter] = useState("Semua status");
  const [subjectFilter, setSubjectFilter] = useState("Semua mata pelajaran");
  const [semesterFilter, setSemesterFilter] = useState("Semua semester");
  const [eventFilter, setEventFilter] = useState("Semua peristiwa");
  const [attendanceDateStart, setAttendanceDateStart] = useState("");
  const [attendanceDateEnd, setAttendanceDateEnd] = useState("");
  const [selectedMovementIds, setSelectedMovementIds] = useState(new Set());
  const [deleteMovementsTarget, setDeleteMovementsTarget] = useState(null);

  const report = buildStudentReports(students, grades, subjects);
  const resolveStudent = createStudentResolver(allStudents);
  const classOptions = [...new Set(students.map((item) => item.kelas).filter(Boolean))].sort((left, right) => String(left).localeCompare(String(right), "id", { numeric: true }));
  const subjectOptions = [...new Set(subjects)].sort((left, right) => String(left).localeCompare(String(right), "id"));
  const eventOptions = ["Pindah", "Keluar", "Aktif Kembali", "Perubahan Kelas", "Naik Kelas", "Lulus"];

  const studentRows = report.filter((item) =>
    `${item.nis || ""} ${item.nama || ""} ${item.kelas || ""}`.toLocaleLowerCase("id-ID").includes(search.toLocaleLowerCase("id-ID"))
    && (classFilter === "Semua kelas" || item.kelas === classFilter)
    && (statusFilter === "Semua status" || (statusFilter === "Lengkap" ? isStudentComplete(item) : !isStudentComplete(item))));
  const gradeRows = grades.filter((item) => {
    const student = resolveStudent(item);
    return `${student?.nama || item.siswa || ""} ${item.mata_pelajaran || ""}`.toLocaleLowerCase("id-ID").includes(search.toLocaleLowerCase("id-ID"))
      && (classFilter === "Semua kelas" || (item.kelas || student?.kelas) === classFilter)
      && (subjectFilter === "Semua mata pelajaran" || item.mata_pelajaran === subjectFilter)
      && (semesterFilter === "Semua semester" || String(item.semester || "").startsWith(semesterFilter));
  }).sort((left, right) => compareClassThenName(left, right, (item) => item.kelas || resolveStudent(item)?.kelas || "", (item) => resolveStudent(item)?.nama || item.siswa || ""));
  const attendanceRows = attendance.filter((item) =>
    `${recordStudentName(item, allStudents)} ${item.kelas || ""} ${item.status || ""}`.toLocaleLowerCase("id-ID").includes(search.toLocaleLowerCase("id-ID"))
    && (classFilter === "Semua kelas" || (item.kelas || resolveStudent(item)?.kelas) === classFilter)
    && (statusFilter === "Semua status" || item.status === statusFilter)
    && (!attendanceDateStart || String(item.tanggal || "") >= attendanceDateStart)
    && (!attendanceDateEnd || String(item.tanggal || "") <= attendanceDateEnd))
    .sort((left, right) => String(right.tanggal || "").localeCompare(String(left.tanggal || "")));
  const eventRows = events.filter((item) =>
    `${item.studentNama || ""} ${item.kelas || ""} ${item.jenis || ""} ${item.detail || ""}`.toLocaleLowerCase("id-ID").includes(search.toLocaleLowerCase("id-ID"))
    && (classFilter === "Semua kelas" || item.kelas === classFilter)
    && (eventFilter === "Semua peristiwa" || item.jenis === eventFilter))
    .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")));
  useEffect(() => {
    setSelectedMovementIds((current) => new Set([...current].filter((id) => eventRows.some((item) => item.id === id))));
  }, [activeTab, search, classFilter, eventFilter, year]);
  const allMovementsSelected = eventRows.length > 0 && eventRows.every((item) => selectedMovementIds.has(item.id));
  const someMovementsSelected = eventRows.some((item) => selectedMovementIds.has(item.id));
  const toggleAllMovements = (checked) => setSelectedMovementIds((current) => {
    const next = new Set(current);
    eventRows.forEach((item) => checked ? next.add(item.id) : next.delete(item.id));
    return next;
  });
  const confirmDeleteMovements = async () => {
    const ids = deleteMovementsTarget?.all ? eventRows.map((item) => item.id) : [...selectedMovementIds];
    if (await onDeleteMovements(ids)) {
      setSelectedMovementIds(new Set());
      setDeleteMovementsTarget(null);
    }
  };

  const schoolAverages = report.filter((item) => item.nilaiRata !== undefined).map((item) => item.nilaiRata);
  const schoolAverage = schoolAverages.length ? average(schoolAverages) : undefined;
  const examGradeCount = grades.filter((grade) => String(grade.jenis_nilai || "Ujian Semester").trim() === "Ujian Semester").length;
  const attendanceCounts = ["Hadir", "Izin", "Sakit", "Alpa"].map((status) => ({
    status,
    count: attendanceRows.filter((item) => item.status === status).length,
  }));

  const tabs = [
    ["summary", "Ringkasan"],
    ["students", "Siswa"],
    ["grades", "Nilai Ujian"],
    ["attendance", "Absensi"],
    ["movements", "Pergerakan Siswa"],
  ];
  const resetTabFilters = () => {
    setSearch("");
    setClassFilter("Semua kelas");
    setStatusFilter("Semua status");
    setSubjectFilter("Semua mata pelajaran");
    setSemesterFilter("Semua semester");
    setEventFilter("Semua peristiwa");
    setAttendanceDateStart("");
    setAttendanceDateEnd("");
  };

  const exportRows = () => {
    if (activeTab === "summary") return [
      ["Ringkasan", "Jumlah"],
      ["Total siswa", students.length],
      ["Rata-rata sekolah", schoolAverage === undefined ? "" : formatNumber(schoolAverage)],
      ["Nilai ujian masuk", examGradeCount],
      ...attendanceCounts.map((item) => [item.status, item.count]),
    ];
    if (activeTab === "students") return [
      ["No", "NIS", "Nama Siswa", "Kelas", "Status"],
      ...studentRows.map((item, index) => [index + 1, item.nis || "", item.nama || "", item.kelas || "", isStudentComplete(item) ? "Lengkap" : "Belum Lengkap"]),
    ];
    if (activeTab === "grades") return [
      ["No", "Nama Siswa", "Kelas", "Mata Pelajaran", "Nilai", "Semester"],
      ...gradeRows.map((item, index) => [index + 1, resolveStudent(item)?.nama || item.siswa || "", item.kelas || resolveStudent(item)?.kelas || "", item.mata_pelajaran || "", item.nilai ?? "", item.semester || ""]),
    ];
    if (activeTab === "attendance") return [
      ["No", "Tanggal", "Nama Siswa", "Kelas", "Status"],
      ...attendanceRows.map((item, index) => [index + 1, item.tanggal || "", recordStudentName(item, allStudents), item.kelas || "", item.status || ""]),
    ];
    return [
      ["No", "Nama Siswa", "Kelas", "Peristiwa", "Tanggal", "Keterangan"],
      ...eventRows.map((item, index) => [index + 1, item.studentNama || "", item.kelas || "", item.jenis || "", formatDateId(item.createdAt), item.detail || ""]),
    ];
  };
  const exportExcel = async () => {
    try {
      await downloadExcel(`laporan-${activeTab}-${year.replace("/", "-")}.xlsx`, exportRows(), tabs.find(([key]) => key === activeTab)?.[1] || "Laporan");
    } catch (error) {
      onExportError(error);
    }
  };

  const printTitle = tabs.find(([key]) => key === activeTab)?.[1] || "Laporan";
  const printRows = exportRows();

  return <>
    <PageTitle eyebrow="REKAPITULASI" title="Laporan" description={`Laporan lengkap tahun pelajaran ${year}.`} action={<div className="page-actions"><button className="button button-quiet" onClick={exportExcel}><ArrowDownToLine size={16} /> Ekspor Excel</button><button className="button button-primary" onClick={() => window.print()}><Printer size={16} /> Cetak / PDF</button></div>} />
    <div className="report-tabs" role="tablist">
      {tabs.map(([key, label]) => <button type="button" role="tab" aria-selected={activeTab === key} className={activeTab === key ? "active" : ""} onClick={() => { setActiveTab(key); resetTabFilters(); }}>{label}</button>)}
    </div>
    {activeTab !== "summary" && <div className={`panel report-filter-panel report-filter-${activeTab}`}>
      <Field label="Pencarian"><div className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={activeTab === "movements" ? "Cari siswa atau peristiwa..." : "Cari laporan..."} /></div></Field>
      {activeTab !== "attendance" && <Field label="Kelas"><CustomSelect className="filter-select" value={classFilter} onChange={(event) => setClassFilter(event.target.value)} ariaLabel="Filter kelas laporan" options={["Semua kelas", ...classOptions]} /></Field>}
      {activeTab === "students" && <Field label="Status profil"><CustomSelect className="filter-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} ariaLabel="Filter status profil" options={["Semua status", "Lengkap", "Belum Lengkap"]} /></Field>}
      {activeTab === "grades" && <>
        <Field label="Mata pelajaran"><CustomSelect className="filter-select" value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)} ariaLabel="Filter mata pelajaran laporan" options={["Semua mata pelajaran", ...subjectOptions]} /></Field>
        <Field label="Semester"><CustomSelect className="filter-select" value={semesterFilter} onChange={(event) => setSemesterFilter(event.target.value)} ariaLabel="Filter semester laporan" options={["Semua semester", "Semester 1", "Semester 2"]} /></Field>
      </>}
      {activeTab === "attendance" && <>
        <Field label="Kelas"><CustomSelect className="filter-select" value={classFilter} onChange={(event) => setClassFilter(event.target.value)} ariaLabel="Filter kelas laporan absensi" options={["Semua kelas", ...classOptions]} /></Field>
        <Field label="Status"><CustomSelect className="filter-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} ariaLabel="Filter status laporan absensi" options={["Semua status", "Hadir", "Izin", "Sakit", "Alpa"]} /></Field>
        <Field label="Tanggal mulai"><DatePicker ariaLabel="Tanggal mulai laporan" value={attendanceDateStart} onChange={(event) => setAttendanceDateStart(event.target.value)} /></Field>
        <Field label="Tanggal akhir"><DatePicker ariaLabel="Tanggal akhir laporan" value={attendanceDateEnd} onChange={(event) => setAttendanceDateEnd(event.target.value)} /></Field>
      </>}
      {activeTab === "movements" && <Field label="Peristiwa"><CustomSelect className="filter-select" value={eventFilter} onChange={(event) => setEventFilter(event.target.value)} ariaLabel="Filter peristiwa laporan" options={["Semua peristiwa", ...eventOptions]} /></Field>}
      <button type="button" className="button button-quiet button-small" onClick={resetTabFilters}>Reset</button>
    </div>}

    {activeTab === "summary" && <>
      <div className="report-stats">
        <div className="panel report-stat"><span>Total siswa</span><b>{students.length}</b><small>Peserta didik terdaftar</small></div>
        <div className="panel report-stat"><span>Rata-rata sekolah</span><b>{schoolAverage === undefined ? "—" : formatNumber(schoolAverage)}</b><small>Nilai Ujian Semester</small></div>
        <div className="panel report-stat"><span>Nilai ujian masuk</span><b>{examGradeCount}</b><small>Catatan nilai ujian</small></div>
      </div>
      <div className="panel page-panel"><PanelHeading title="Ringkasan Absensi" /><div className="report-summary-grid">{attendanceCounts.map((item) => <div key={item.status}><span>{item.status}</span><b>{item.count}</b></div>)}</div></div>
      <div className="panel page-panel"><PanelHeading title="Rekap Nilai Siswa" /><div className="table-scroll"><table className="data-table full-table"><thead><tr><th>No</th><th>NIS</th><th>Nama Siswa</th><th>Kelas</th><th>Cakupan</th><th>Rata-rata</th></tr></thead><tbody>{report.map((item, index) => <tr key={item.id}><td>{index + 1}</td><td>{item.nis || "—"}</td><td><b>{item.nama}</b></td><td>{item.kelas || "—"}</td><td>{item.jumlahNilai}/{item.jumlahNilaiDiharapkan}</td><td>{item.nilaiRata === undefined ? "—" : formatNumber(item.nilaiRata)}</td></tr>)}</tbody></table></div></div>
    </>}

    {activeTab === "students" && <div className="panel page-panel"><PanelHeading title="Laporan Siswa" /><div className="table-scroll"><table className="data-table full-table"><thead><tr><th>No</th><th>NIS</th><th>Nama Siswa</th><th>Kelas</th><th>Status Profil</th></tr></thead><tbody>{studentRows.map((item, index) => <tr key={item.id}><td>{index + 1}</td><td>{item.nis || "—"}</td><td><b>{item.nama}</b></td><td>{item.kelas || "—"}</td><td>{isStudentComplete(item) ? "Lengkap" : "Belum Lengkap"}</td></tr>)}</tbody></table></div></div>}
    {activeTab === "grades" && <div className="panel page-panel"><PanelHeading title="Laporan Nilai Ujian" /><div className="table-scroll"><table className="data-table full-table"><thead><tr><th>No</th><th>Nama Siswa</th><th>Kelas</th><th>Mata Pelajaran</th><th>Nilai</th><th>Semester</th></tr></thead><tbody>{gradeRows.map((item, index) => <tr key={item.id}><td>{index + 1}</td><td>{resolveStudent(item)?.nama || item.siswa || "—"}</td><td>{item.kelas || resolveStudent(item)?.kelas || "—"}</td><td>{item.mata_pelajaran || "—"}</td><td>{item.nilai ?? "—"}</td><td>{item.semester || "—"}</td></tr>)}</tbody></table></div></div>}
    {activeTab === "attendance" && <div className="panel page-panel"><PanelHeading title="Laporan Absensi" /><div className="table-scroll"><table className="data-table full-table"><thead><tr><th>No</th><th>Tanggal</th><th>Nama Siswa</th><th>Kelas</th><th>Status</th></tr></thead><tbody>{attendanceRows.map((item, index) => <tr key={item.id}><td>{index + 1}</td><td>{formatDateId(item.tanggal)}</td><td>{recordStudentName(item, allStudents)}</td><td>{item.kelas || "—"}</td><td>{item.status || "—"}</td></tr>)}</tbody></table></div></div>}
    {activeTab === "movements" && <div className="panel page-panel">
      <div className="report-movement-heading"><PanelHeading title="Laporan Pergerakan Siswa" />{isAdmin && <div className="report-movement-actions">
        {selectedMovementIds.size > 0 && <button type="button" className="button button-danger button-small" onClick={() => setDeleteMovementsTarget({ all: false })}><Trash2 size={14} /> Hapus terpilih ({selectedMovementIds.size})</button>}
        {eventRows.length > 0 && <button type="button" className="button button-danger button-small" onClick={() => setDeleteMovementsTarget({ all: true })}><Trash2 size={14} /> Hapus semua hasil filter</button>}
      </div>}</div>
      <div className="table-scroll"><table className="data-table full-table"><thead><tr>{isAdmin && <th className="selection-column"><input type="checkbox" aria-label="Pilih semua riwayat pergerakan hasil filter" checked={allMovementsSelected} ref={(element) => { if (element) element.indeterminate = someMovementsSelected && !allMovementsSelected; }} onChange={(event) => toggleAllMovements(event.target.checked)} /></th>}<th>No</th><th>Nama Siswa</th><th>Kelas</th><th>Peristiwa</th><th>Tanggal</th><th>Keterangan</th></tr></thead><tbody>{eventRows.map((item, index) => <tr key={item.id}>{isAdmin && <td className="selection-column"><input type="checkbox" aria-label={`Pilih riwayat ${item.studentNama || item.id}`} checked={selectedMovementIds.has(item.id)} onChange={(event) => setSelectedMovementIds((current) => {
        const next = new Set(current);
        if (event.target.checked) next.add(item.id);
        else next.delete(item.id);
        return next;
      })} /></td>}<td>{index + 1}</td><td>{item.studentNama || "—"}</td><td>{item.kelas || "—"}</td><td>{item.jenis || "—"}</td><td>{formatDateId(item.createdAt)}</td><td>{item.detail || "—"}</td></tr>)}</tbody></table></div>
    </div>}
    {deleteMovementsTarget && <ConfirmModal title="Hapus riwayat pergerakan?" text={deleteMovementsTarget.all ? `Semua ${eventRows.length} riwayat pada hasil filter akan dipindahkan ke kotak sampah.` : `Sebanyak ${selectedMovementIds.size} riwayat terpilih akan dipindahkan ke kotak sampah.`} onCancel={() => setDeleteMovementsTarget(null)} onConfirm={confirmDeleteMovements} busy={false} confirmLabel="Hapus Riwayat" />}

    {createPortal(<div className="report-print-document"><h1>Laporan {printTitle}</h1><p>Tahun Pelajaran {year}</p><table className="data-table report-print-table"><thead><tr>{printRows[0]?.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{printRows.slice(1).map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table></div>, document.body)}
  </>;
}

function SettingsPage({
  isAdmin, classes, year, activeTab, onChangeTab, schoolIdentity, identityLoading, busy, onSaveSchool, onLoadUsers, onSaveUser, onDeleteUser,
  onLoadTrash, onRestoreTrash, onPermanentlyDeleteTrash, onPermanentlyDeleteTrashItems, onLoadActivity, onClearActivity,
  onResetPassword, onExportBackup, onRestoreBackupDocuments, onRestoreBackupPhoto, onBackupComplete, onRestoreComplete,
}) {
  const tabs = [
    ["identity", "Identitas Sekolah", Building2],
    ...(isAdmin ? [["users", "Manajemen Pengguna", UserCog], ["trash", "Kotak Sampah", Trash2], ["activity", "Log Aktivitas", ClipboardList], ["backup", "Backup & Restore", Archive]] : []),
  ];
  const selectedTab = tabs.some(([key]) => key === activeTab) ? activeTab : "identity";
  useEffect(() => {
    if (selectedTab !== activeTab) onChangeTab(selectedTab);
  }, [activeTab, onChangeTab, selectedTab]);
  return <><PageTitle title="Pengaturan" />
    <div className="settings-tabs" role="tablist" aria-label="Tab pengaturan">
      {tabs.map(([key, label, Icon]) => <button key={key} type="button" role="tab" aria-selected={selectedTab === key} className={`settings-tab ${selectedTab === key ? "active" : ""}`} onClick={() => onChangeTab(key)}><Icon size={16} />{label}</button>)}
    </div>
    <section className="panel settings-tab-panel" role="tabpanel">
      {selectedTab === "identity" && (identityLoading
        ? <SettingsInlineSkeleton />
        : <SchoolIdentityForm identity={schoolIdentity} busy={busy} isAdmin={isAdmin} onSave={onSaveSchool} />)}
      {selectedTab === "users" && <UserManagementPanel classes={classes} year={year} busy={busy} onLoad={onLoadUsers} onSave={onSaveUser} onDelete={onDeleteUser} onResetPassword={onResetPassword} />}
      {selectedTab === "trash" && <TrashManagementPanel busy={busy} onLoad={onLoadTrash} onRestore={onRestoreTrash} onPermanentlyDelete={onPermanentlyDeleteTrash} onPermanentlyDeleteMany={onPermanentlyDeleteTrashItems} />}
      {selectedTab === "activity" && <ActivityLogPanel onLoad={onLoadActivity} onClear={onClearActivity} />}
      {selectedTab === "backup" && <BackupRestorePanel onExport={onExportBackup} onRestoreDocuments={onRestoreBackupDocuments} onRestorePhoto={onRestoreBackupPhoto} onBackupComplete={onBackupComplete} onRestoreComplete={onRestoreComplete} />}
    </section>
  </>;
}

const ACTIVITY_ACTION_LABELS = {
  login: "Masuk ke aplikasi",
  logout: "Keluar dari aplikasi",
  create: "Menambahkan",
  update: "Memperbarui",
  delete: "Menghapus",
  move: "Memindahkan",
  restore: "Memulihkan",
  "permanent-delete": "Menghapus permanen",
  deactivate: "Menonaktifkan",
  import: "Mengimpor",
  rollover: "Menyiapkan tahun pelajaran",
  transfer: "Mencatat pindah sekolah untuk",
  exit: "Mencatat keluar untuk",
  reactivate: "Mengaktifkan kembali",
  graduate: "Meluluskan",
  backup: "Membuat cadangan",
};
const ACTIVITY_RESOURCE_LABELS = {
  account: "akun",
  profile: "profil akun",
  student: "siswa",
  alumni: "alumni",
  grade: "nilai ujian",
  attendance: "absensi",
  photo: "foto semester",
  subject: "mata pelajaran",
  class: "kelas",
  "academic-year": "tahun pelajaran",
  "school-identity": "identitas sekolah",
  trash: "data di kotak sampah",
  backup: "cadangan",
};

function formatActivityDescription(item) {
  if (item.activityType === "login" || item.activityType === "logout") {
    return ACTIVITY_ACTION_LABELS[item.activityType] || "Aktivitas akun";
  }
  if (item.activityType === "move-class") {
    return `Memindahkan ${Number(item.count) > 1 ? `${item.count} siswa` : "siswa"} ke kelas`;
  }
  if (item.activityType === "rollover") {
    return `${ACTIVITY_ACTION_LABELS.rollover} · ${Number(item.count) || 0} siswa dipindahkan atau diluluskan`;
  }
  if (item.activityType === "backup" || (item.activityType === "restore" && item.resourceType === "backup")) {
    return `${item.activityType === "backup" ? "Membuat" : "Memulihkan"} backup · ${Number(item.count) || 0} dokumen/foto`;
  }
  if (item.activityType === "move") {
    const resource = ACTIVITY_RESOURCE_LABELS[item.resourceType] || "data";
    return `Memindahkan ${resource} ke kotak sampah${Number(item.count) > 1 ? ` · ${item.count}` : ""}`;
  }
  const action = ACTIVITY_ACTION_LABELS[item.activityType] || "Mengubah";
  const resource = ACTIVITY_RESOURCE_LABELS[item.resourceType] || "data";
  const count = Number(item.count) > 1 ? ` · ${item.count}` : "";
  return `${action} ${resource}${count}`;
}

function formatActivityTimestamp(value) {
  const date = value && typeof value.toDate === "function" ? value.toDate() : new Date(value || "");
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ActivityLogPanel({ onLoad, onClear }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const logs = await onLoad();
      if (!Array.isArray(logs)) throw new Error("Daftar log aktivitas tidak valid.");
      setItems(logs);
    } catch (loadError) {
      setError(getError(loadError));
    } finally {
      setLoading(false);
    }
  }, [onLoad]);
  useEffect(() => { void load(); }, [load]);
  const clearHistory = async () => {
    setClearing(true);
    setError("");
    setStatus("");
    try {
      const result = await onClear();
      if (!Number.isInteger(result.deleted) || !Number.isInteger(result.failed)) {
        throw new Error("Respons penghapusan log aktivitas tidak valid.");
      }
      setConfirmOpen(false);
      setStatus(`${result.deleted} riwayat aktivitas dihapus.`);
      await load();
      if (result.failed) setError(`${result.failed} riwayat gagal dihapus. Muat ulang untuk memeriksa hasilnya.`);
    } catch (clearError) {
      setError(getError(clearError));
    } finally {
      setClearing(false);
    }
  };
  return <>
    <div className="settings-panel-heading activity-log-heading">
      <div><h3>Log Aktivitas Admin dan Guru</h3></div>
      <div className="activity-log-actions">
        <button type="button" className="button button-quiet button-small" onClick={() => void load()} disabled={loading || clearing}><RotateCcw size={14} /> Muat ulang</button>
        <button type="button" className="button button-danger button-small" onClick={() => setConfirmOpen(true)} disabled={loading || clearing || !items.length}><Trash2 size={14} /> Hapus riwayat</button>
      </div>
    </div>
    {status && <p className="activity-log-status" role="status">{status}</p>}
    {error && <div className="inline-error" role="alert">{error}<button type="button" onClick={() => void load()} disabled={loading}>Coba lagi</button></div>}
    {loading ? <SettingsInlineSkeleton /> : items.length
      ? <div className="table-scroll activity-log-table-scroll"><table className="data-table full-table"><thead><tr><th>Waktu</th><th>Nama akun</th><th>Peran</th><th>Aktivitas</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}>
        <td>{formatActivityTimestamp(item.createdAt)}</td><td>{item.actorName || "—"}</td><td>{item.actorRole || "—"}</td><td>{formatActivityDescription(item)}</td>
      </tr>)}</tbody></table></div>
      : !error && <div className="empty-inline">Belum ada riwayat aktivitas.</div>}
    {confirmOpen && <ConfirmModal title="Hapus seluruh riwayat aktivitas?" text="Semua log aktivitas Admin dan Guru akan dihapus permanen. Tindakan ini tidak dapat dibatalkan." onCancel={() => setConfirmOpen(false)} onConfirm={clearHistory} busy={clearing} confirmLabel="Hapus Riwayat" />}
  </>;
}

const BACKUP_COLLECTION_NAMES = [
  "siswa", "alumni", "nilai", "foto", "absensi", "penempatan_siswa", "riwayat_siswa",
  "kelas", "tahun_pelajaran", "users", "konfigurasi", "mata_pelajaran", "activity_logs", "sampah",
];
const BACKUP_MAX_FILE_BYTES = 500 * 1024 * 1024;
const BACKUP_MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const BACKUP_CHUNK_MAX_BYTES = 350 * 1024;

function backupPhotoSources(backup) {
  const livePhotos = (backup.collections.foto || []).map((document) => ({
    targetType: "foto",
    targetId: document.id,
    photo: document.data,
  }));
  const trashedPhotos = (backup.collections.sampah || [])
    .filter((document) => document.data?.originalCollection === "foto")
    .map((document) => ({
      targetType: "sampah",
      targetId: document.id,
      photo: document.data.data,
    }));
  return [...livePhotos, ...trashedPhotos].filter(({ photo }) => photo
    && (photo.storageProvider === "r2" || photo.storagePath || isExternalPhotoUrl(photo.url)));
}

function validateBackupBundle(backup, archive) {
  if (!backup || backup.format !== "buku-induk-digital-backup" || backup.version !== 1) {
    throw new Error("Format file backup tidak didukung.");
  }
  if (backup.projectId !== import.meta.env.VITE_FIREBASE_PROJECT_ID) {
    throw new Error("Backup ini berasal dari proyek Firebase yang berbeda.");
  }
  if (!backup.collections || typeof backup.collections !== "object" || Array.isArray(backup.collections)) {
    throw new Error("Daftar koleksi di file backup tidak valid.");
  }
  const unknownCollections = Object.keys(backup.collections).filter((name) => !BACKUP_COLLECTION_NAMES.includes(name));
  if (unknownCollections.length) throw new Error(`Koleksi backup tidak dikenal: ${unknownCollections.join(", ")}.`);
  for (const collectionName of BACKUP_COLLECTION_NAMES) {
    const documents = backup.collections[collectionName];
    if (!Array.isArray(documents)) throw new Error(`Data koleksi ${collectionName} tidak lengkap.`);
    const ids = new Set();
    for (const document of documents) {
      if (!document || typeof document.id !== "string" || !document.id.trim() || document.id.includes("/")
        || !document.data || typeof document.data !== "object" || Array.isArray(document.data)) {
        throw new Error(`Dokumen pada koleksi ${collectionName} tidak valid.`);
      }
      if (ids.has(document.id)) throw new Error(`ID dokumen duplikat pada koleksi ${collectionName}.`);
      ids.add(document.id);
    }
  }
  if (!Array.isArray(backup.photoObjects)) throw new Error("Daftar berkas foto backup tidak valid.");
  const photoRefs = new Set();
  for (const photo of backup.photoObjects) {
    if (!photo || !["foto", "sampah"].includes(photo.targetType)
      || typeof photo.targetId !== "string" || !photo.targetId.trim() || photo.targetId.includes("/")
      || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(photo.contentType)) {
      throw new Error("Referensi foto di file backup tidak valid.");
    }
    const reference = `${photo.targetType}/${photo.targetId}`;
    if (photoRefs.has(reference)) throw new Error("Referensi foto backup duplikat.");
    photoRefs.add(reference);
    const extension = photoFileExtension(photo.contentType);
    const expectedPath = `photos/${photo.targetType}/${encodeURIComponent(photo.targetId)}.${extension}`;
    if (photo.file !== expectedPath || !archive.file(expectedPath)) {
      throw new Error(`Berkas foto backup untuk ${photo.targetId} tidak ditemukan.`);
    }
  }
  return {
    documentCount: BACKUP_COLLECTION_NAMES.reduce((total, name) => total + backup.collections[name].length, 0),
    photoCount: backup.photoObjects.length,
  };
}

async function getBackupPhotoBlob(source) {
  if (source.photo.storageProvider === "r2") {
    return photoStorageBlobRequest("backup-download", {
      targetType: source.targetType,
      targetId: source.targetId,
    });
  }
  return getPhotoBlobForDownload(source.photo);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const separator = result.indexOf(",");
      if (separator < 0) reject(new Error("Berkas foto gagal diproses."));
      else resolve(result.slice(separator + 1));
    };
    reader.onerror = () => reject(reader.error || new Error("Berkas foto gagal dibaca."));
    reader.readAsDataURL(blob);
  });
}

function buildBackupChunks(documents, collectionName) {
  const chunks = [];
  let current = [];
  for (const document of documents) {
    const candidate = [...current, document];
    const size = new TextEncoder().encode(JSON.stringify({ collectionName, documents: candidate })).byteLength;
    if (candidate.length > 100 || size > BACKUP_CHUNK_MAX_BYTES) {
      if (!current.length) throw new Error(`Dokumen ${document.id} pada ${collectionName} terlalu besar untuk dipulihkan.`);
      chunks.push(current);
      current = [document];
      const singleSize = new TextEncoder().encode(JSON.stringify({ collectionName, documents: current })).byteLength;
      if (singleSize > BACKUP_CHUNK_MAX_BYTES) throw new Error(`Dokumen ${document.id} pada ${collectionName} terlalu besar untuk dipulihkan.`);
    } else current = candidate;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function BackupRestorePanel({ onExport, onRestoreDocuments, onRestorePhoto, onBackupComplete, onRestoreComplete }) {
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [backupPreview, setBackupPreview] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  const createBackup = async () => {
    setWorking(true);
    setProgress("Mengambil data aplikasi...");
    setError("");
    setSuccess("");
    try {
      const backup = await onExport();
      if (!backup || backup.format !== "buku-induk-digital-backup") {
        throw new Error("Respons backup tidak valid.");
      }
      const archive = new JSZip();
      const photoObjects = [];
      const sources = backupPhotoSources(backup);
      for (let index = 0; index < sources.length; index += 1) {
        const source = sources[index];
        setProgress(`Mengunduh foto ${index + 1} dari ${sources.length}...`);
        const blob = await getBackupPhotoBlob(source);
        if (blob.size > BACKUP_MAX_PHOTO_BYTES) {
          throw new Error(`Foto ${source.targetId} melebihi batas pemulihan 5 MB.`);
        }
        const contentType = blob.type || source.photo.contentType || "image/jpeg";
        if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(contentType)) {
          throw new Error(`Format foto untuk ${source.targetId} tidak didukung.`);
        }
        const extension = photoFileExtension(contentType);
        const file = `photos/${source.targetType}/${encodeURIComponent(source.targetId)}.${extension}`;
        archive.file(file, blob);
        photoObjects.push({
          targetType: source.targetType,
          targetId: source.targetId,
          file,
          contentType,
        });
      }
      backup.photoObjects = photoObjects;
      archive.file("backup.json", JSON.stringify(backup, null, 2));
      const counts = validateBackupBundle(backup, archive);
      setProgress("Menyusun arsip backup...");
      const content = await archive.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 3 },
      }, (metadata) => setProgress(`Menyusun arsip backup... ${Math.round(metadata.percent)}%`));
      if (content.size > BACKUP_MAX_FILE_BYTES) throw new Error("Ukuran backup melebihi batas unduhan 500 MB.");
      const url = URL.createObjectURL(content);
      const link = document.createElement("a");
      link.href = url;
      link.download = `backup-buku-induk-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setSuccess(`Backup selesai: ${counts.documentCount} dokumen dan ${counts.photoCount} foto.`);
      setProgress("");
      onBackupComplete(counts.documentCount, counts.photoCount);
    } catch (backupError) {
      setError(`Backup gagal: ${getError(backupError)}`);
      setProgress("");
    } finally {
      setWorking(false);
    }
  };

  const chooseBackup = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setBackupPreview(null);
    setError("");
    setSuccess("");
    if (!file) return;
    if (file.size > BACKUP_MAX_FILE_BYTES) {
      setError("File backup melebihi batas maksimal 500 MB.");
      return;
    }
    setWorking(true);
    setProgress("Memeriksa file backup...");
    try {
      const archive = await JSZip.loadAsync(file);
      const manifestFile = archive.file("backup.json");
      if (!manifestFile) throw new Error("File backup.json tidak ditemukan di dalam arsip.");
      const backup = JSON.parse(await manifestFile.async("text"));
      const counts = validateBackupBundle(backup, archive);
      setBackupPreview({ fileName: file.name, backup, archive, ...counts });
    } catch (fileError) {
      setError(`File backup tidak dapat digunakan: ${getError(fileError)}`);
    } finally {
      setWorking(false);
      setProgress("");
      setFileInputKey((key) => key + 1);
    }
  };

  const restoreBackup = async () => {
    if (!backupPreview) return;
    setConfirmOpen(false);
    setWorking(true);
    setError("");
    setSuccess("");
    let restoredDocuments = 0;
    let restoredPhotos = 0;
    try {
      for (const collectionName of BACKUP_COLLECTION_NAMES) {
        const documents = backupPreview.backup.collections[collectionName];
        for (const chunk of buildBackupChunks(documents, collectionName)) {
          setProgress(`Memulihkan ${collectionName}: ${restoredDocuments + chunk.length} dari ${backupPreview.documentCount} dokumen...`);
          const result = await onRestoreDocuments(collectionName, chunk);
          if (result?.restored !== chunk.length) throw new Error(`Jumlah dokumen hasil pemulihan ${collectionName} tidak sesuai.`);
          restoredDocuments += chunk.length;
        }
      }
      for (let index = 0; index < backupPreview.backup.photoObjects.length; index += 1) {
        const photo = backupPreview.backup.photoObjects[index];
        setProgress(`Memulihkan foto ${index + 1} dari ${backupPreview.photoCount}...`);
        const blob = await backupPreview.archive.file(photo.file).async("blob");
        const data = await blobToBase64(blob);
        const result = await onRestorePhoto({
          targetType: photo.targetType,
          targetId: photo.targetId,
          contentType: photo.contentType,
          data,
        });
        if (result?.restored !== true) throw new Error(`Foto ${photo.targetId} gagal dipulihkan.`);
        restoredPhotos += 1;
      }
      setSuccess(`Restore selesai: ${restoredDocuments} dokumen dan ${restoredPhotos} foto digabungkan.`);
      setProgress("");
      onRestoreComplete(restoredDocuments, restoredPhotos);
    } catch (restoreError) {
      setError(`Restore berhenti setelah ${restoredDocuments} dokumen dan ${restoredPhotos} foto: ${getError(restoreError)}`);
      setProgress("");
    } finally {
      setWorking(false);
    }
  };

  return <>
    <div className="settings-panel-heading"><div><h3>Backup dan Restore</h3></div><button type="button" className="button button-primary" onClick={() => void createBackup()} disabled={working}><ArrowDownToLine size={16} /> Buat Backup</button></div>
    <div className="backup-restore-controls">
      <input key={fileInputKey} id="backup-restore-file" type="file" accept=".zip,application/zip" onChange={chooseBackup} disabled={working} />
      <label className="button button-quiet backup-file-button" htmlFor="backup-restore-file"><Upload size={15} /> Pilih File Backup</label>
      {backupPreview && <span className="backup-file-summary">{backupPreview.fileName} · {backupPreview.documentCount} dokumen · {backupPreview.photoCount} foto</span>}
      {backupPreview && <button type="button" className="button button-danger" onClick={() => setConfirmOpen(true)} disabled={working}><Archive size={15} /> Pulihkan Backup</button>}
    </div>
    {progress && <p className="backup-progress" role="status">{progress}</p>}
    {error && <div className="inline-error" role="alert">{error}</div>}
    {success && <p className="activity-log-status" role="status">{success}</p>}
    {backupPreview && <p className="backup-merge-note">Mode gabung: dokumen dengan ID sama akan diperbarui; dokumen lain tetap ada. Profil pengguna dapat memperbarui peran/status akun di aplikasi, tetapi tidak mengubah akun atau kata sandi Firebase Authentication.</p>}
    {confirmOpen && backupPreview && <ConfirmModal title="Gabungkan isi backup?" text={`File ${backupPreview.fileName} akan memulihkan ${backupPreview.documentCount} dokumen dan ${backupPreview.photoCount} foto. Dokumen dengan ID sama akan diperbarui; data lain tidak dihapus. Profil Admin/Guru dari backup juga dapat mengganti profil aplikasi.`} onCancel={() => setConfirmOpen(false)} onConfirm={restoreBackup} busy={working} confirmLabel="Pulihkan & Gabungkan" />}
  </>;
}

function SchoolIdentityForm({ identity, busy, isAdmin, onSave }) {
  const [form, setForm] = useState({ ...DEFAULT_SCHOOL_IDENTITY, ...identity });
  const [imageError, setImageError] = useState("");
  const [bannerImageError, setBannerImageError] = useState("");
  useEffect(() => setForm({ ...DEFAULT_SCHOOL_IDENTITY, ...identity }), [identity]);
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const chooseLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const logoData = await prepareSmallImageData(file);
      setForm((current) => ({ ...current, logoData }));
      setImageError("");
    } catch (error) {
      setImageError(getError(error));
    }
  };
  const chooseBannerImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const dashboardWelcomeImage = await prepareSmallImageData(file);
      setForm((current) => ({ ...current, dashboardWelcomeImage }));
      setBannerImageError("");
    } catch (error) {
      setBannerImageError(getError(error));
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    if (await onSave(form)) {
      setImageError("");
      setBannerImageError("");
    }
  };
  return <form className="school-identity-form" onSubmit={submit}>
    <div className="settings-section-heading"><div className="settings-section-icon"><Building2 size={18} /></div><div><h3>Identitas Sekolah</h3></div></div>
    <div className="form-grid settings-form-grid">
      <Field label="Nama sekolah" required><input className="field" value={form.namaSekolah} onChange={change("namaSekolah")} maxLength={120} required disabled={!isAdmin || busy} /></Field>
      <Field label="Jenjang pendidikan" required><CustomSelect className="field" value={form.jenjangPendidikan} onChange={change("jenjangPendidikan")} required ariaLabel="Jenjang pendidikan sekolah" options={SCHOOL_EDUCATION_LEVELS.map(({ value, label }) => ({ value, label }))} disabled={!isAdmin || busy} /></Field>
      <Field label="NPSN"><input className="field" value={form.npsn} onChange={change("npsn")} maxLength={30} disabled={!isAdmin || busy} /></Field>
      <Field label="Alamat"><textarea className="field field-textarea settings-address" value={form.alamat} onChange={change("alamat")} maxLength={500} disabled={!isAdmin || busy} /></Field>
      <Field label="Nama kepala sekolah"><input className="field" value={form.namaKepalaSekolah} onChange={change("namaKepalaSekolah")} maxLength={120} disabled={!isAdmin || busy} /></Field>
      <Field label="NIP"><input className="field" value={form.nip} onChange={change("nip")} maxLength={30} inputMode="numeric" disabled={!isAdmin || busy} /></Field>
      <div className="field-wrap span-two"><span className="field-label">Logo sekolah</span><div className="school-logo-editor">
        <div className="school-logo-preview">{form.logoData ? <img src={form.logoData} alt="Pratinjau logo sekolah" /> : <ImagePlus size={27} />}</div>
        <div className="school-logo-actions"><input className="field file-field" type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} disabled={!isAdmin || busy} /></div>
        {Boolean(form.logoData) && isAdmin && <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => setForm((current) => ({ ...current, logoData: "" }))}>Hapus logo</button>}
      </div>{imageError && <span className="form-error">{imageError}</span>}</div>
      <div className="span-two dashboard-welcome-settings">
        <h4>Banner selamat datang dashboard</h4>
        <div className="field-wrap dashboard-banner-upload">
          <span className="field-label">Gambar banner</span>
          <div className="dashboard-banner-editor">
            <div className="dashboard-banner-preview"><img src={form.dashboardWelcomeImage || "/assets/school-banner.svg"} alt="Pratinjau banner dashboard" /></div>
            <div className="school-logo-actions">
              <input className="field file-field" type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseBannerImage} disabled={!isAdmin || busy} />
              {Boolean(form.dashboardWelcomeImage) && isAdmin && <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => setForm((current) => ({ ...current, dashboardWelcomeImage: "" }))}>Gunakan banner bawaan</button>}
            </div>
          </div>
          {bannerImageError && <span className="form-error">{bannerImageError}</span>}
        </div>
      </div>
    </div>
    {!isAdmin && <p className="settings-readonly-note">Hanya Admin yang dapat mengubah identitas sekolah.</p>}
    {isAdmin && <footer className="settings-form-footer"><button className="button button-primary" disabled={busy}><Save size={16} />{busy ? "Menyimpan..." : "Simpan Identitas"}</button></footer>}
  </form>;
}

function ProfileEditModal({ profile, email, busy, onClose, onSave }) {
  const [nama, setNama] = useState(profile.nama || "");
  const [photoData, setPhotoData] = useState(undefined);
  const [photoError, setPhotoError] = useState("");
  const currentPhoto = profile.fotoProfilData || profile.photoURL || profile.fotoProfil || "";
  const previewPhoto = photoData === undefined ? currentPhoto : photoData;
  const choosePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setPhotoData(await prepareSmallImageData(file));
      setPhotoError("");
    } catch (error) {
      setPhotoError(getError(error));
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    const values = { nama, ...(photoData !== undefined ? { fotoProfilData: photoData } : {}) };
    if (await onSave(values)) onClose();
  };

  return <Modal title="Edit Profil" onClose={onClose}>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        <Field label="Nama pengguna" required>
          <input className="field" value={nama} onChange={(event) => setNama(event.target.value)} maxLength={120} required disabled={busy} />
        </Field>
        <Field label="Email">
          <input className="field" type="email" value={email} readOnly disabled />
        </Field>
        <div className="field-wrap span-two">
          <span className="field-label">Foto profil</span>
          <div className="user-photo-upload">
            <div className="user-photo-preview">{previewPhoto ? <img src={previewPhoto} alt="Foto profil" /> : <UserRound size={28} />}</div>
            <div><input className="field file-field" type="file" accept="image/png,image/jpeg,image/webp" onChange={choosePhoto} disabled={busy} /><small>Foto akan tampil di header aplikasi.</small></div>
            {Boolean(previewPhoto) && <button type="button" className="button button-quiet button-small" onClick={() => setPhotoData("")} disabled={busy}>Hapus foto</button>}
          </div>
          {photoError && <span className="form-error">{photoError}</span>}
        </div>
      </div>
      <footer className="modal-foot">
        <button type="button" className="button button-quiet" onClick={onClose}>Batal</button>
        <button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Profil"}</button>
      </footer>
    </form>
  </Modal>;
}

function UserManagementPanel({ classes, year, busy, onLoad, onSave, onDelete, onResetPassword }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [userModal, setUserModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    onLoad().then((items) => {
      if (!Array.isArray(items)) throw new Error("Respons daftar pengguna tidak valid.");
      if (active) setUsers(items);
    }).catch((error) => {
      if (active) setLoadError(getError(error));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [reloadVersion]);
  const save = async (values) => {
    if (await onSave(values)) {
      setUserModal(null);
      setReloadVersion((version) => version + 1);
    }
  };
  const confirmDelete = async () => {
    if (await onDelete(deleteTarget.uid)) {
      setDeleteTarget(null);
      setReloadVersion((version) => version + 1);
    }
  };
  const currentUid = auth?.currentUser?.uid;
  return <>
    <div className="settings-panel-heading"><div><h3>Manajemen Pengguna</h3></div><button className="button button-primary" onClick={() => setUserModal({ record: null })}><Plus size={16} /> Tambah Pengguna</button></div>
    {loadError && <div className="inline-error">{loadError}<button onClick={() => setReloadVersion((version) => version + 1)}>Coba lagi</button></div>}
    {loading ? <SettingsInlineSkeleton /> : <div className="table-scroll settings-table-scroll"><table className="data-table full-table"><thead><tr><th>No.</th><th>Nama</th><th>Peran</th><th>Kelas ditugaskan</th><th>Email</th><th>Status</th><th>Aksi</th></tr></thead><tbody>{users.map((item, index) => <tr key={item.uid}><td>{index + 1}</td><td><div className="managed-user-name"><UserPhotoAvatar name={item.nama} src={item.fotoProfilData} /><b>{item.nama || "—"}</b></div></td><td>{item.role === "Guru" ? "Wali Kelas" : item.role}</td><td>{item.role === "Admin" ? "Semua kelas" : (item.kelasIds || []).join(", ") || "Belum ditugaskan"}</td><td>{item.email || "—"}</td><td><span className={`status-tag ${item.aktif ? "status-ok" : "status-warn"}`}>{item.aktif ? "Aktif" : "Nonaktif"}</span></td><td><div className="row-actions"><button className="row-icon" title="Edit pengguna" onClick={() => setUserModal({ record: item })}><Pencil size={15} /></button><button className="row-icon" title="Reset kata sandi" disabled={busy} onClick={() => setResetTarget(item)}><KeyRound size={15} /></button><button className="row-icon danger-icon" title={item.uid === currentUid ? "Akun yang sedang digunakan tidak dapat dihapus" : "Pindahkan pengguna ke kotak sampah"} disabled={item.uid === currentUid || busy} onClick={() => setDeleteTarget(item)}><Trash2 size={15} /></button></div></td></tr>)}</tbody></table>{!users.length && <EmptyState text="Belum ada pengguna aplikasi." />}</div>}
    {userModal && <UserModal key={userModal.record?.uid || "new"} record={userModal.record} classes={classes} year={year} currentUid={currentUid} busy={busy} onClose={() => setUserModal(null)} onSave={save} />}
    {deleteTarget && <ConfirmModal title="Pindahkan pengguna ke kotak sampah?" text={`Akun ${deleteTarget.nama} akan dinonaktifkan. Akun dapat dipulihkan dari tab Kotak Sampah.`} onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete} busy={busy} confirmLabel="Pindahkan" />}
    {resetTarget && <PasswordResetModal user={resetTarget} busy={busy} onClose={() => setResetTarget(null)} onReset={onResetPassword} />}
  </>;
}

function PasswordResetModal({ user, busy, onClose, onReset }) {
  const [mode, setMode] = useState("generate");
  const [password, setPassword] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setResult(null);
    setCopied(false);
    const response = await onReset({
      uid: user.uid,
      mode,
      ...(mode === "custom" ? { password } : {}),
    });
    if (!response) {
      setError("Reset kata sandi gagal. Periksa pesan aplikasi lalu coba lagi.");
      return;
    }
    setResult(response);
    if (mode === "custom") setPassword("");
  };
  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(result.password);
      setCopied(true);
      setError("");
    } catch {
      setError("Clipboard tidak tersedia. Pilih dan salin kata sandi secara manual.");
    }
  };
  return <Modal title={`Reset kata sandi · ${user.nama}`} onClose={onClose}>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        <p className="span-two password-reset-description">Pilih kata sandi acak yang dibuat sistem atau masukkan kata sandi khusus untuk akun ini.</p>
        <label className="password-reset-option span-two"><input type="radio" name="password-reset-mode" value="generate" checked={mode === "generate"} onChange={() => { setMode("generate"); setResult(null); setError(""); }} /> Buat kata sandi acak yang kuat</label>
        <label className="password-reset-option span-two"><input type="radio" name="password-reset-mode" value="custom" checked={mode === "custom"} onChange={() => { setMode("custom"); setResult(null); setError(""); }} /> Tentukan kata sandi sendiri</label>
        {mode === "custom" && <Field label="Kata sandi baru" required><input className="field" type="password" autoComplete="new-password" minLength={6} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required /></Field>}
        {result?.password && <div className="password-reset-result span-two" role="status"><label className="field-label" htmlFor="generated-password">Kata sandi baru (tampilkan sekali dan simpan dengan aman)</label><div className="password-reset-copy"><input id="generated-password" className="field" value={result.password} readOnly onFocus={(event) => event.target.select()} /><button type="button" className="button button-quiet button-small" onClick={copyPassword}>{copied ? "Tersalin" : "Salin"}</button></div></div>}
        {result?.reset && !result.password && <p className="photo-download-success span-two" role="status">Kata sandi khusus berhasil diperbarui.</p>}
        {error && <div className="form-error span-two" role="alert">{error}</div>}
      </div>
      <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose} disabled={busy}>Tutup</button><button className="button button-primary" disabled={busy || (mode === "custom" && password.length < 6)}><KeyRound size={15} />{busy ? "Memproses..." : mode === "generate" ? "Buat & Reset" : "Reset Kata Sandi"}</button></footer>
    </form>
  </Modal>;
}

function UserModal({ record, classes, year, currentUid, busy, onClose, onSave }) {
  const isEditing = Boolean(record);
  const isSelf = record?.uid === currentUid;
  const [form, setForm] = useState({
    uid: record?.uid || "",
    nama: record?.nama || "",
    role: record?.role || "Guru",
    email: record?.email || "",
    aktif: record?.aktif ?? true,
    kelasIds: record?.kelasIds || (record?.kelas ? [record.kelas] : []),
    password: "",
  });
  const [photoData, setPhotoData] = useState(undefined);
  const [photoError, setPhotoError] = useState("");
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const toggleClass = (className, checked) => setForm((current) => ({
    ...current,
    kelasIds: checked
      ? (current.role === "Guru" ? [className] : [...new Set([...current.kelasIds, className])])
      : current.kelasIds.filter((value) => value !== className),
  }));
  const assignedClasses = [...new Set(form.kelasIds)];
  const unavailableClasses = assignedClasses.filter((name) => !classes.some((item) => item.nama === name));
  const availableClasses = classes.filter((item) => !assignedClasses.includes(item.nama));
  const choosePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      setPhotoData(await prepareSmallImageData(file));
      setPhotoError("");
    } catch (error) {
      setPhotoError(getError(error));
    }
  };
  const submit = async (event) => {
    event.preventDefault();
    const values = { ...form, ...(photoData !== undefined ? { fotoProfilData: photoData } : {}) };
    if (await onSave(values)) onClose();
  };
  return <Modal title={isEditing ? "Edit Pengguna" : "Tambah Pengguna"} onClose={onClose} wide>
    <form onSubmit={submit}><div className="modal-body form-grid">
      <Field label="Nama pengguna" required><input className="field" value={form.nama} onChange={change("nama")} maxLength={120} required /></Field>
      <Field label="Peran" required><CustomSelect className="field" value={form.role} onChange={(event) => setForm((current) => ({
        ...current,
        role: event.target.value,
        kelasIds: event.target.value === "Guru" ? current.kelasIds.slice(0, 1) : current.kelasIds,
      }))} required ariaLabel="Peran pengguna" options={[{ value: "Admin", label: "Admin" }, { value: "Guru", label: "Wali Kelas" }]} disabled={busy || isSelf} /></Field>
      <Field label="Email" required><input className="field" type="email" autoComplete="email" value={form.email} onChange={change("email")} required disabled={busy || isSelf} /></Field>
      {!isEditing && <Field label="Kata sandi awal" required><input className="field" type="password" autoComplete="new-password" value={form.password} onChange={change("password")} minLength={6} required /></Field>}
      {form.role === "Guru" && <div className="field-wrap span-two">
        <span className="field-label">Kelas yang ditugaskan · {year}</span>
        <CustomSelect
          className="field"
          value=""
          onChange={(event) => {
            if (event.target.value) toggleClass(event.target.value, true);
          }}
          ariaLabel={`Pilih kelas Guru tahun pelajaran ${year}`}
          placeholder="Pilih kelas"
          searchable
          disabled={busy || isSelf || availableClasses.length === 0 || (form.role === "Guru" && assignedClasses.length >= 1)}
          options={[{ value: "", label: availableClasses.length ? "Pilih kelas" : "Tidak ada kelas tersedia", disabled: true }, ...availableClasses.map((item) => ({ value: item.nama, label: item.nama }))]}
        />
        {!!assignedClasses.length && <div className="settings-assigned-classes">{assignedClasses.map((name) => <span className="settings-assigned-class" key={name}>
          <span>{name}{unavailableClasses.includes(name) ? " (tidak tersedia pada tahun ini)" : ""}</span>
          <button type="button" className="icon-btn" aria-label={`Hapus penugasan kelas ${name}`} onClick={() => toggleClass(name, false)} disabled={busy || isSelf}><X size={14} /></button>
        </span>)}</div>}
        {!classes.length && <small>Belum ada kelas untuk tahun pelajaran {year}.</small>}
        {form.aktif && !assignedClasses.length && <small className="form-error">Guru aktif harus ditugaskan minimal ke satu kelas.</small>}
        {form.role === "Guru" && assignedClasses.length >= 1 && <small>Wali Kelas hanya dapat ditugaskan ke satu kelas.</small>}
      </div>}
      <label className="field-wrap"><span className="field-label">Status akun</span><span className="settings-checkbox-field"><input type="checkbox" checked={form.aktif} onChange={(event) => setForm((current) => ({ ...current, aktif: event.target.checked }))} disabled={busy || isSelf} /><span>{form.aktif ? "Aktif" : "Nonaktif"}</span></span></label>
      <div className="field-wrap"><span className="field-label">Foto profil</span><div className="user-photo-upload"><div className="user-photo-preview">{photoData ? <img src={photoData} alt="Pratinjau foto profil" /> : <img src="/assets/teacher-avatar.svg" alt="" />}</div><div><input className="field file-field" type="file" accept="image/png,image/jpeg,image/webp" onChange={choosePhoto} disabled={busy} />{record?.hasFotoProfil && photoData === undefined && <small>Foto profil saat ini tersimpan. Pilih file baru untuk menggantinya.</small>}</div></div>{photoError && <span className="form-error">{photoError}</span>}</div>
      {isSelf && <p className="settings-readonly-note span-two">Email, peran, dan status akun yang sedang digunakan dikunci untuk mencegah kehilangan akses.</p>}
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy || (form.role === "Guru" && form.aktif && !assignedClasses.length)}>{busy ? "Menyimpan..." : isEditing ? "Simpan Perubahan" : "Tambah Pengguna"}</button></footer></form>
  </Modal>;
}

function TrashManagementPanel({ busy, onLoad, onRestore, onPermanentlyDelete, onPermanentlyDeleteMany }) {
  const [items, setItems] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [bulkDeleteTarget, setBulkDeleteTarget] = useState(null);
  const [restoreTarget, setRestoreTarget] = useState(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    onLoad().then((rows) => {
      if (!Array.isArray(rows)) throw new Error("Respons kotak sampah tidak valid.");
      if (active) {
        setItems(rows);
        setSelectedIds((current) => new Set([...current].filter((id) => rows.some((item) => item.id === id))));
      }
    }).catch((error) => {
      if (active) setLoadError(getError(error));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [reloadVersion]);
  const restore = async () => {
    if (!restoreTarget) return;
    if (await onRestore(restoreTarget.id)) {
      setRestoreTarget(null);
      setReloadVersion((version) => version + 1);
    }
  };
  const permanentlyDelete = async () => {
    if (await onPermanentlyDelete(deleteTarget.id)) {
      setDeleteTarget(null);
      setReloadVersion((version) => version + 1);
    }
  };
  const permanentlyDeleteMany = async () => {
    if (!bulkDeleteTarget?.ids.length) return;
    await onPermanentlyDeleteMany(bulkDeleteTarget.ids);
    setBulkDeleteTarget(null);
    setSelectedIds(new Set());
    setReloadVersion((version) => version + 1);
  };
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));
  const someSelected = items.some((item) => selectedIds.has(item.id));
  const toggleAll = (checked) => setSelectedIds(checked
    ? new Set(items.map((item) => item.id))
    : new Set());
  const itemTypeName = (type) => ({
    siswa: "Siswa", nilai: "Nilai", foto: "Foto", absensi: "Absensi", riwayat_siswa: "Riwayat siswa", users: "Pengguna",
  }[type] || type);
  return <>
    <div className="settings-panel-heading"><div><h3>Kotak Sampah</h3></div><div className="settings-trash-actions"><span className="trash-count">{items.length} data</span>{selectedIds.size > 0 && <button className="button button-danger button-small" disabled={busy} onClick={() => setBulkDeleteTarget({ ids: [...selectedIds], all: false })}><Trash2 size={14} /> Hapus Terpilih ({selectedIds.size})</button>}<button className="button button-danger button-small" disabled={busy || !items.length} onClick={() => setBulkDeleteTarget({ ids: items.map((item) => item.id), all: true })}><Trash2 size={14} /> Hapus Semua</button></div></div>
    {loadError && <div className="inline-error">{loadError}<button onClick={() => setReloadVersion((version) => version + 1)}>Coba lagi</button></div>}
    {loading ? <SettingsInlineSkeleton /> : <div className="table-scroll settings-table-scroll"><table className="data-table full-table"><thead><tr><th className="selection-column"><input type="checkbox" aria-label="Pilih semua data di kotak sampah" checked={allSelected} ref={(element) => { if (element) element.indeterminate = someSelected && !allSelected; }} onChange={(event) => toggleAll(event.target.checked)} disabled={busy || !items.length} /></th><th>No.</th><th>Data</th><th>Jenis</th><th>Dihapus</th><th>Aksi</th></tr></thead><tbody>{items.map((item, index) => <tr key={item.id}>
      <td className="selection-column"><input type="checkbox" aria-label={`Pilih ${item.itemName}`} checked={selectedIds.has(item.id)} onChange={(event) => setSelectedIds((current) => {
        const next = new Set(current);
        if (event.target.checked) next.add(item.id);
        else next.delete(item.id);
        return next;
      })} disabled={busy} /></td><td>{index + 1}</td><td><b>{item.itemName}</b></td><td>{itemTypeName(item.itemType)}</td><td>{item.deletedAt ? new Date(item.deletedAt).toLocaleString("id-ID") : "—"}</td><td><div className="row-actions"><button className="row-icon" title="Pulihkan data" disabled={busy} onClick={() => setRestoreTarget(item)}><RotateCcw size={15} /></button><button className="row-icon danger-icon" title="Hapus permanen" disabled={busy} onClick={() => setDeleteTarget(item)}><Trash2 size={15} /></button></div></td>
    </tr>)}</tbody></table>{!items.length && <EmptyState text="Kotak sampah kosong." />}</div>}
    {restoreTarget && <ConfirmModal title="Pulihkan data?" text={`Data ${restoreTarget.itemName} akan dikembalikan dari kotak sampah.`} onCancel={() => setRestoreTarget(null)} onConfirm={restore} busy={busy} confirmLabel="Pulihkan" confirmClass="button-primary" />}
    {deleteTarget && <ConfirmModal title="Hapus permanen?" text={`Data ${deleteTarget.itemName} akan dihapus permanen dan tidak dapat dipulihkan.`} onCancel={() => setDeleteTarget(null)} onConfirm={permanentlyDelete} busy={busy} confirmLabel="Hapus Permanen" confirmClass="button-danger" />}
    {bulkDeleteTarget && <ConfirmModal title={bulkDeleteTarget.all ? "Hapus semua data?" : "Hapus data terpilih?"} text={`${bulkDeleteTarget.ids.length} data akan dihapus permanen dan tidak dapat dipulihkan.`} onCancel={() => setBulkDeleteTarget(null)} onConfirm={permanentlyDeleteMany} busy={busy} confirmLabel={bulkDeleteTarget.all ? "Hapus Semua" : "Hapus Terpilih"} confirmClass="button-danger" />}
  </>;
}

function SettingsInlineSkeleton() {
  return <div className="settings-inline-loading" role="status" aria-label="Memuat data"><i /><i /><i /></div>;
}

async function prepareSmallImageData(file) {
  if (!file.type.startsWith("image/")) throw new Error("Pilih file gambar yang valid.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Ukuran gambar sebelum kompresi maksimal 12 MB.");
  const image = await createImageBitmap(file);
  const maxDimension = 512;
  const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    image.close();
    throw new Error("Peramban tidak dapat memproses gambar.");
  }

  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  let blob = null;
  for (const quality of [0.82, 0.68, 0.54, 0.4]) {
    blob = await new Promise((resolve, reject) => canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error("Kompresi gambar gagal.")),
      "image/webp",
      quality,
    ));
    if (blob.size <= 150 * 1024) break;
  }
  if (!blob || blob.size > 150 * 1024) throw new Error("Gambar tetap melebihi 150 KB setelah kompresi.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Gambar terkompresi tidak dapat dibaca."));
    reader.readAsDataURL(blob);
  });
}

function StudentPreviewModal({ title = "Pratinjau data siswa", record, photos = [], grades = [], students = [], classes = [], homeroomUsers = [], events, year, schoolIdentity, onClose }) {
  const { printSections } = createStudentBookPrintSections(record);
  const gradeHistory = getStudentGradeHistory(record, grades, students);
  const [gradeHistoryOpen, setGradeHistoryOpen] = useState(false);
  const [selectedGradeYear, setSelectedGradeYear] = useState("");
  const [selectedGradeKey, setSelectedGradeKey] = useState("");
  const gradeHistoryByYear = useMemo(() => {
    const years = new Map();
    gradeHistory.forEach((group) => {
      if (!years.has(group.tahunPelajaran)) years.set(group.tahunPelajaran, []);
      years.get(group.tahunPelajaran).push(group);
    });
    return [...years.entries()].map(([tahunPelajaran, semesters]) => ({ tahunPelajaran, semesters }));
  }, [gradeHistory]);
  const sortedPhotos = [...photos].sort((left, right) => {
    const leftTime = Number(left.updatedAt?.seconds || left.createdAt?.seconds || 0);
    const rightTime = Number(right.updatedAt?.seconds || right.createdAt?.seconds || 0);
    return rightTime - leftTime;
  });
  return <Modal title={title} onClose={onClose} wide>
    <div className="modal-body">
      <div className="detail-grid">
        <Detail label="NIS" value={record.nis} />
        <Detail label="Nama lengkap" value={record.nama} />
        <Detail label="Kelas" value={record.kelas} />
        <Detail label="Jenis kelamin" value={record.jenis_kelamin} />
        <Detail label="Tempat lahir" value={record.tempat_lahir} />
        <Detail label="Tanggal lahir" value={record.tanggal_lahir ? formatDateId(record.tanggal_lahir) : ""} />
        <Detail label="Nama wali" value={record.nama_wali} />
        <Detail label="No. HP wali" value={record.no_hp_wali} />
        <Detail label="Status data" value={isStudentComplete(record) ? "Lengkap" : "Belum Lengkap"} />
        {OPTIONAL_STUDENT_FIELD_GROUPS.flatMap((group) => group.fields).map((field) => (
          <Detail key={field.key} label={field.label} value={record[field.key]} />
        ))}
      </div>
      <section className="student-extra-section student-preview-grade-history">
        <button type="button" className="button button-quiet student-grade-history-toggle" aria-expanded={gradeHistoryOpen} onClick={() => setGradeHistoryOpen((open) => !open)}>
          <span>Nilai Ujian</span><span className="filter-count">{gradeHistory.reduce((count, group) => count + group.records.length, 0)}</span><ChevronDown size={15} />
        </button>
        {gradeHistoryOpen && <div className="student-grade-history-options">
          {!gradeHistoryByYear.length && <p className="muted">Belum ada nilai ujian yang terisi.</p>}
          {gradeHistoryByYear.map(({ tahunPelajaran, semesters }) => <div className="student-grade-year" key={tahunPelajaran}>
            <button type="button" className="button button-quiet student-grade-year-button" aria-expanded={selectedGradeYear === tahunPelajaran} onClick={() => {
              setSelectedGradeYear((selected) => selected === tahunPelajaran ? "" : tahunPelajaran);
              setSelectedGradeKey("");
            }}>Tahun Pelajaran {tahunPelajaran}<ChevronDown size={14} /></button>
            {selectedGradeYear === tahunPelajaran && <>
              <div className="student-grade-semester-buttons">{semesters.map((group) => {
                const key = `${group.tahunPelajaran}\u0000${group.semester}`;
                return <button type="button" key={key} className={`button button-small ${selectedGradeKey === key ? "button-primary" : "button-quiet"}`} aria-pressed={selectedGradeKey === key} onClick={() => setSelectedGradeKey(key)}>{group.semester}</button>;
              })}</div>
              {semesters.filter((group) => `${group.tahunPelajaran}\u0000${group.semester}` === selectedGradeKey).map((group) => <div className="student-grade-history-group" key={`${group.tahunPelajaran}-${group.semester}`}>
                <div className="table-scroll"><table className="data-table"><thead><tr><th>Mata Pelajaran</th><th>Jenis Nilai</th><th>Nilai</th></tr></thead><tbody>{group.records.map((grade) => <tr key={grade.id}><td>{grade.mata_pelajaran || "—"}</td><td>{grade.jenis_nilai || "Ujian Semester"}</td><td><span className="score-pill">{formatNumber(grade.nilai)}</span></td></tr>)}</tbody></table></div>
              </div>)}
            </>}
          </div>)}
        </div>}
      </section>
      <section className="student-extra-section student-preview-photos">
        <div className="student-photo-heading"><h3>Foto Semester</h3></div>
        {sortedPhotos.length
          ? <div className="student-photo-gallery">{sortedPhotos.map((photo) => <PhotoAnchor className="student-photo-card" key={photo.id} photo={photo}>
            <PhotoImage photo={photo} alt={`Foto ${photo.semester || "semester"}`} />
            <span>{photo.semester ? displaySemester(photo.semester) : "Foto semester"}</span>
            {photo.tahunPelajaran && <small>Tahun pelajaran {photo.tahunPelajaran}</small>}
          </PhotoAnchor>)}</div>
          : <p className="muted">Belum ada foto semester.</p>}
      </section>
      <section className="student-extra-section student-event-history">
        <div className="student-photo-heading"><h3>Riwayat Status Siswa</h3></div>
        {events.length ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Tanggal</th><th>Tahun Pelajaran</th><th>Status / Peristiwa</th><th>Keterangan</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{formatDateId(event.createdAt)}</td><td>{event.tahunPelajaran}</td><td>{event.jenis} · {event.kelas}</td><td>{event.detail || "—"}</td></tr>)}</tbody></table></div> : <p className="muted">Belum ada riwayat perubahan status.</p>}
      </section>
    </div>
    <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Tutup</button><button type="button" className="button button-primary" onClick={() => window.print()}><Printer size={16} /> Cetak / Simpan PDF</button></footer>
    {createPortal(<StudentBookPrintDocument record={record} year={year} schoolIdentity={schoolIdentity} sections={printSections} grades={grades} students={students} classes={classes} homeroomUsers={homeroomUsers} />, document.body)}
  </Modal>;
}

function AttendancePreviewModal({ record, students, onClose }) {
  const student = resolveStudentForRecord(record, students);
  return <Modal title="Pratinjau absensi" onClose={onClose}>
    <div className="modal-body">
      <div className="detail-grid">
        <Detail label="Nama siswa" value={student?.nama || record.siswa} />
        <Detail label="NIS" value={student?.nis} />
        <Detail label="Kelas" value={record.kelas || student?.kelas} />
        <Detail label="Tanggal" value={record.tanggal ? formatDateId(record.tanggal) : ""} />
        <Detail label="Status kehadiran" value={record.status || "Belum ditentukan"} />
      </div>
    </div>
    <footer className="modal-foot"><button type="button" className="button button-primary" onClick={onClose}>Tutup</button></footer>
  </Modal>;
}

function GradePreviewModal({ record, students, onClose }) {
  const student = resolveStudentForRecord(record, students);
  return <Modal title="Pratinjau nilai" onClose={onClose}>
    <div className="modal-body">
      <div className="detail-grid">
        <Detail label="Nama siswa" value={student?.nama || record.siswa} />
        <Detail label="NIS" value={student?.nis} />
        <Detail label="Kelas" value={student?.kelas} />
        <Detail label="Mata pelajaran" value={record.mata_pelajaran} />
        <Detail label="Jenis nilai" value={record.jenis_nilai || "Ujian Semester"} />
        <Detail label="Nilai" value={formatNumber(record.nilai)} />
        <Detail label="Semester" value={record.semester} />
        <Detail label="Tahun pelajaran" value={record.tahunPelajaran} />
      </div>
    </div>
    <footer className="modal-foot"><button type="button" className="button button-primary" onClick={onClose}>Tutup</button></footer>
  </Modal>;
}

function StudentModal({ record, photos, year, classes, isAdmin, focusPhoto, busy, onClose, onSave }) {
  const [form, setForm] = useState({
    nis: record?.nis || "", nama: record?.nama || "", kelas: record?.kelas || "",
    jenis_kelamin: record?.jenis_kelamin || "", tempat_lahir: record?.tempat_lahir || "",
    tanggal_lahir: record?.tanggal_lahir || "", nama_wali: record?.nama_wali || "",
    no_hp_wali: String(record?.no_hp_wali || "").replace(/\D/g, ""),
    ...Object.fromEntries(OPTIONAL_STUDENT_FIELD_GROUPS.flatMap((group) => group.fields.map((field) => [
      field.key, getStudentProfileFieldValue(field, record),
    ]))),
  });
  const [photoFiles, setPhotoFiles] = useState({ "Semester 1": null, "Semester 2": null });
  const [photoPreviews, setPhotoPreviews] = useState({});
  const [removedPhotoIds, setRemovedPhotoIds] = useState([]);
  const [cropTarget, setCropTarget] = useState(null);
  const [photoError, setPhotoError] = useState("");
  const photoFileInputs = useRef({});
  const photoPreviewUrls = useRef({});
  const photoSection = useRef(null);
  const change = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const changeDigits = (key, maxLength) => (event) => {
    let value = String(event.target.value ?? "").replace(/\D/g, "");
    if (Number.isFinite(maxLength)) value = value.slice(0, maxLength);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const changeProfileField = (field) => (event) => setForm((current) => ({
    ...current,
    [field.key]: sanitizeStudentProfileInput(field, event.target.value),
  }));
  const classNames = [...new Set([...classes.map((item) => item.nama), form.kelas].filter(Boolean))];
  const removedIds = new Set(removedPhotoIds);
  const photoToReplaceBySemester = Object.fromEntries(["Semester 1", "Semester 2"].map((semester) => [
    semester,
    photos.find((photo) => photo.semester?.startsWith(semester)
      && photo.studentId === record?.id
      && photo.storageProvider === "r2"
      && /^[a-f0-9]{64}$/i.test(photo.id)) || null,
  ]));
  const savedPhotoBySemester = Object.fromEntries(["Semester 1", "Semester 2"].map((semester) => [
    semester,
    photos.find((photo) => photo.semester?.startsWith(semester) && !removedIds.has(photo.id)) || null,
  ]));
  useEffect(() => () => { Object.values(photoPreviewUrls.current).forEach((url) => URL.revokeObjectURL(url)); }, []);
  useEffect(() => {
    if (!focusPhoto) return;
    photoSection.current?.scrollIntoView({ block: "nearest" });
    photoFileInputs.current[focusPhoto]?.focus();
  }, [focusPhoto]);
  const clearPhoto = (semester) => {
    const nextPreviewUrls = { ...photoPreviewUrls.current };
    if (nextPreviewUrls[semester]) URL.revokeObjectURL(nextPreviewUrls[semester]);
    delete nextPreviewUrls[semester];
    photoPreviewUrls.current = nextPreviewUrls;
    setPhotoFiles((current) => ({ ...current, [semester]: null }));
    setPhotoPreviews((current) => ({ ...current, [semester]: "" }));
    if (photoFileInputs.current[semester]) photoFileInputs.current[semester].value = "";
  };
  const removeSavedPhoto = (semester) => {
    const savedPhoto = savedPhotoBySemester[semester];
    if (savedPhoto) setRemovedPhotoIds((current) => [...new Set([...current, savedPhoto.id])]);
  };
  const acceptCroppedPhoto = (file) => {
    const semester = cropTarget.semester;
    const preview = URL.createObjectURL(file);
    if (photoPreviewUrls.current[semester]) URL.revokeObjectURL(photoPreviewUrls.current[semester]);
    photoPreviewUrls.current = { ...photoPreviewUrls.current, [semester]: preview };
    setPhotoFiles((current) => ({ ...current, [semester]: file }));
    setPhotoPreviews((current) => ({ ...current, [semester]: preview }));
    if (photoFileInputs.current[semester]) photoFileInputs.current[semester].value = "";
    setPhotoError("");
    setCropTarget(null);
  };
  const cancelPhotoCrop = () => {
    if (cropTarget && photoFileInputs.current[cropTarget.semester]) {
      photoFileInputs.current[cropTarget.semester].value = "";
    }
    setCropTarget(null);
  };
  const handlePhotoFile = (semester) => (event) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    if (!selected.type.startsWith("image/")) {
      clearPhoto(semester); setPhotoError(`${semester}: pilih file gambar yang valid.`); return;
    }
    if (selected.size > 12 * 1024 * 1024) {
      clearPhoto(semester); setPhotoError(`${semester}: ukuran file maksimal 12 MB sebelum kompresi.`); return;
    }
    setPhotoError("");
    setCropTarget({ file: selected, semester });
  };
  const submit = (event) => {
    event.preventDefault();
    onSave(form, photoFiles, removedPhotoIds, photoToReplaceBySemester);
  };
  return <Modal title={cropTarget ? `Crop Foto ${cropTarget.semester}` : record ? "Edit data siswa" : "Tambah siswa baru"} onClose={cropTarget ? cancelPhotoCrop : onClose} wide>
    {cropTarget
      ? <StudentPhotoCropContent file={cropTarget.file} semester={cropTarget.semester} onClose={cancelPhotoCrop} onCrop={acceptCroppedPhoto} />
      : <form onSubmit={submit}><div className="modal-body form-grid">
    <Field label="NIS" required><input className="field" type="text" inputMode="numeric" autoComplete="off" maxLength={10} pattern="[0-9]{1,10}" value={form.nis} onChange={changeDigits("nis", 10)} required /></Field><Field label="Nama lengkap" required><input className="field" value={form.nama} onChange={change("nama")} required /></Field>
    <Field label="Kelas" required>{classes.length ? <CustomSelect className="field" value={form.kelas} onChange={change("kelas")} required ariaLabel="Kelas" placeholder="Pilih kelas" disabled={Boolean(record) && !isAdmin} options={[{ value: "", label: "Pilih kelas", disabled: true }, ...classNames]} /> : <input className="field" value={form.kelas} onChange={change("kelas")} required disabled={Boolean(record) && !isAdmin} />}</Field><Field label="Jenis kelamin" required><CustomSelect className="field" value={form.jenis_kelamin} onChange={change("jenis_kelamin")} required ariaLabel="Jenis kelamin" placeholder="Pilih jenis kelamin" options={[{ value: "", label: "Pilih jenis kelamin", disabled: true }, "Laki-laki", "Perempuan"]} /></Field>
    <Field label="Tempat lahir" required><input className="field" value={form.tempat_lahir} onChange={change("tempat_lahir")} required /></Field><Field label="Tanggal lahir" required><DatePicker ariaLabel="Tanggal lahir" value={form.tanggal_lahir} onChange={change("tanggal_lahir")} required /></Field>
    {OPTIONAL_STUDENT_FIELD_GROUPS.map((group) => <section className="student-extra-section span-two" key={group.title}>
      <div className="student-photo-heading"><h3>{group.title}</h3><small>{group.fields.filter((field) => String(form[field.key] || "").trim()).length}/{group.fields.length} data terisi</small></div>
      <div className="form-grid">{group.fields.map((field) => <Field label={field.label} key={field.key}>
        <StudentProfileFieldInput
          field={field}
          value={form[field.key]}
          onChange={field.numericOnly || field.numericFormat ? changeProfileField(field) : change(field.key)}
        />
      </Field>)}</div>
    </section>)}
    <section className="student-photo-section span-two" ref={photoSection}>
      <div className="student-photo-heading"><h3>Foto Semester</h3></div>
      <div className="student-photo-fields">
        {["Semester 1", "Semester 2"].map((semester) => {
          const savedPhoto = savedPhotoBySemester[semester];
          const selectedFile = photoFiles[semester];
          return <div className="student-semester-upload" key={semester}>
            <Field label={`Unggah foto ${semester}`}>
              <input ref={(element) => { photoFileInputs.current[semester] = element; }} className="field file-field" type="file" accept="image/*" onChange={handlePhotoFile(semester)} />
            </Field>
            {(photoPreviews[semester] || savedPhoto) && <div className="upload-preview student-photo-preview">
              {photoPreviews[semester]
                ? <img src={photoPreviews[semester]} alt={`Pratinjau foto ${semester}`} />
                : <PhotoImage photo={savedPhoto} alt={`Foto tersimpan ${semester}`} />}
              <span>{selectedFile?.name || `${semester} · ${savedPhoto?.tahunPelajaran || year}`}</span>
              <div className="student-photo-preview-actions">
                <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => photoFileInputs.current[semester]?.click()}>Ganti Foto</button>
                {selectedFile
                  ? <button type="button" className="button button-quiet button-small" disabled={busy} onClick={() => clearPhoto(semester)}>Hapus Pilihan</button>
                  : savedPhoto && isAdmin
                    ? <button type="button" className="button button-quiet button-small danger-text" disabled={busy} onClick={() => removeSavedPhoto(semester)}>Hapus Foto</button>
                    : null}
              </div>
            </div>}
            {photoToReplaceBySemester[semester] && selectedFile && <small>Foto tersimpan akan diganti saat data disimpan.</small>}
          </div>;
        })}
      </div>
      {photoError && <div className="form-error">{photoError}</div>}
    </section>
  </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Data"}</button></footer></form>}
  </Modal>;
}

function StudentPhotoCropContent({ file, semester, onClose, onCrop }) {
  const canvasRef = useRef(null);
  const imageRef = useRef(null);
  const dragRef = useRef(null);
  const [imageSize, setImageSize] = useState(null);
  const [cropRect, setCropRect] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    createImageBitmap(file).then((image) => {
      if (!active) {
        image.close();
        return;
      }
      imageRef.current = image;
      setImageSize({ width: image.width, height: image.height });
    }).catch((cropError) => {
      if (active) setError(getError(cropError));
    });
    return () => {
      active = false;
      imageRef.current?.close();
      imageRef.current = null;
    };
  }, [file]);

  useEffect(() => {
    if (imageSize) setCropRect(getPortraitCropRect(imageSize.width, imageSize.height, zoom));
  }, [imageSize, zoom]);

  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!image || !canvas || !cropRect) return;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Peramban tidak dapat menampilkan pratinjau crop.");
      return;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, cropRect.x, cropRect.y, cropRect.width, cropRect.height, 0, 0, canvas.width, canvas.height);
  }, [cropRect, imageSize]);

  const startCropDrag = (event) => {
    if (!cropRect || !imageSize) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      boundsWidth: bounds.width,
      boundsHeight: bounds.height,
      crop: cropRect,
    };
  };
  const moveCrop = (event) => {
    const drag = dragRef.current;
    if (!drag) return;
    const x = drag.crop.x - ((event.clientX - drag.pointerX) * drag.crop.width) / drag.boundsWidth;
    const y = drag.crop.y - ((event.clientY - drag.pointerY) * drag.crop.height) / drag.boundsHeight;
    setCropRect({
      ...drag.crop,
      x: Math.max(0, Math.min(imageSize.width - drag.crop.width, x)),
      y: Math.max(0, Math.min(imageSize.height - drag.crop.height, y)),
    });
  };
  const finishCropDrag = () => { dragRef.current = null; };

  const useCroppedPhoto = async () => {
    const image = imageRef.current;
    if (!image || !cropRect) return;
    setError("");
    try {
      const units = Math.max(1, Math.floor(Math.min(cropRect.width / 3, cropRect.height / 4, 1440 / 4)));
      const output = document.createElement("canvas");
      output.width = units * 3;
      output.height = units * 4;
      const context = output.getContext("2d");
      if (!context) throw new Error("Peramban tidak dapat memproses crop foto.");
      context.drawImage(image, cropRect.x, cropRect.y, cropRect.width, cropRect.height, 0, 0, output.width, output.height);
      const blob = await new Promise((resolve, reject) => output.toBlob(
        (result) => result ? resolve(result) : reject(new Error("Crop foto gagal diproses.")),
        "image/jpeg",
        0.92,
      ));
      const baseName = file.name.replace(/\.[^.]+$/, "") || "foto-siswa";
      onCrop(new File([blob], `${baseName}-3x4.jpg`, { type: "image/jpeg", lastModified: Date.now() }));
    } catch (cropError) {
      setError(getError(cropError));
    }
  };

  return <>
    <div className="modal-body student-photo-crop-body">
      <p className="muted">Atur posisi foto dalam bingkai 3×4. Seret foto untuk menggeser, lalu gunakan penggeser untuk memperbesar.</p>
      <div className="student-photo-crop-frame">
        {imageSize
          ? <canvas ref={canvasRef} width="300" height="400" aria-label={`Pratinjau crop foto ${semester}`} onPointerDown={startCropDrag} onPointerMove={moveCrop} onPointerUp={finishCropDrag} onPointerCancel={finishCropDrag} />
          : <span>{error || "Memuat foto..."}</span>}
      </div>
      <label className="student-photo-crop-zoom">
        <span>Perbesar foto · {zoom.toFixed(1)}×</span>
        <input type="range" min="1" max="3" step="0.05" value={zoom} disabled={!imageSize} onChange={(event) => setZoom(Number(event.target.value))} />
      </label>
      {error && imageSize && <div className="form-error">{error}</div>}
    </div>
    <footer className="modal-foot">
      <button type="button" className="button button-quiet" onClick={onClose}>Batal</button>
      <button type="button" className="button button-primary" disabled={!cropRect || Boolean(error)} onClick={useCroppedPhoto}>Gunakan Foto 3×4</button>
    </footer>
  </>;
}

function AttendanceModal({ record, students, classes = [], busy, onClose, onSave, onBulkSave }) {
  const localToday = new Date();
  const today = `${localToday.getFullYear()}-${String(localToday.getMonth() + 1).padStart(2, "0")}-${String(localToday.getDate()).padStart(2, "0")}`;
  const linkedStudent = record ? resolveStudentForRecord(record, students) : null;
  const [kelas, setKelas] = useState(record?.kelas || linkedStudent?.kelas || "");
  const [tanggal, setTanggal] = useState(record?.tanggal || today);
  const [rangeMode, setRangeMode] = useState(false);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  const [statuses, setStatuses] = useState({});
  const [rosterSearch, setRosterSearch] = useState("");
  const [status, setStatus] = useState(record?.status || "Hadir");
  const classOptions = [...new Set([
    ...classes.map((item) => String(item.nama || "").trim()),
    ...students.filter(isActiveStudent).map((student) => String(student.kelas || "").trim()),
  ].filter(Boolean))].sort((left, right) => left.localeCompare(right, "id", { numeric: true }));
  const studentsInClass = students.filter(isActiveStudent)
    .filter((student) => String(student.kelas || "").trim() === kelas)
    .sort((left, right) => String(left.nama || "").localeCompare(String(right.nama || ""), "id"));
  const filteredStudentsInClass = studentsInClass.filter((student) =>
    String(student.nama || "").toLocaleLowerCase("id-ID").includes(rosterSearch.trim().toLocaleLowerCase("id-ID")));
  useEffect(() => {
    if (!record) setStatuses((current) => {
      const next = { ...current };
      studentsInClass.forEach((student) => { if (!next[student.id]) next[student.id] = "Hadir"; });
      return next;
    });
  }, [kelas, record, studentsInClass.map((student) => student.id).join("|")]);
  if (record) {
    return <Modal title="Edit absensi" onClose={onClose}><form onSubmit={(event) => {
      event.preventDefault();
      onSave({ studentId: linkedStudent?.id || record.studentId, tanggal, status });
    }}><div className="modal-body form-grid">
      <Field label="Nama siswa" required><input className="field" value={linkedStudent?.nama || record.siswa || ""} readOnly /></Field>
      <Field label="Tanggal" required><DatePicker ariaLabel="Tanggal absensi" value={tanggal} onChange={(event) => setTanggal(event.target.value)} required /></Field>
      <Field label="Status kehadiran" required><CustomSelect className="field" value={status} onChange={(event) => setStatus(event.target.value)} required ariaLabel="Status kehadiran" options={["Hadir", "Izin", "Sakit", "Alpa"]} /></Field>
    </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan Absensi"}</button></footer></form></Modal>;
  }
  const submit = (event) => {
    event.preventDefault();
    if (!kelas || !studentsInClass.length) return;
    const dates = rangeMode
      ? (() => {
        if (!rangeStart || !rangeEnd || rangeEnd < rangeStart) return [];
        const result = [];
        const cursor = new Date(`${rangeStart}T00:00:00`);
        const end = new Date(`${rangeEnd}T00:00:00`);
        while (cursor <= end) {
          result.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`);
          cursor.setDate(cursor.getDate() + 1);
        }
        return result;
      })()
      : tanggal ? [tanggal] : [];
    if (!dates.length) return;
    onBulkSave?.(dates.flatMap((date) => studentsInClass.map((student) => ({
      studentId: student.id,
      siswa: student.nama,
      kelas,
      tanggal: date,
      status: statuses[student.id] || "Hadir",
    }))));
  };
  return <Modal title="Catat absensi" onClose={onClose} wide>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        <Field label="Kelas" required><CustomSelect className="field" value={kelas} onChange={(event) => setKelas(event.target.value)} required ariaLabel="Kelas absensi" placeholder="Pilih kelas" options={[{ value: "", label: "Pilih kelas", disabled: true }, ...classOptions]} /></Field>
        <Field label="Tanggal" required><DatePicker ariaLabel="Tanggal absensi" value={tanggal} onChange={(event) => setTanggal(event.target.value)} required={!rangeMode} disabled={rangeMode} /></Field>
        <div className="span-two attendance-range-toggle"><button type="button" className={`button ${rangeMode ? "button-primary" : "button-quiet"} button-small`} onClick={() => setRangeMode((current) => !current)}><CalendarDays size={15} /> Rentang tanggal</button></div>
        {rangeMode && <>
          <Field label="Tanggal mulai" required><DatePicker ariaLabel="Tanggal mulai rentang absensi" value={rangeStart} onChange={(event) => setRangeStart(event.target.value)} required /></Field>
          <Field label="Tanggal akhir" required><DatePicker ariaLabel="Tanggal akhir rentang absensi" value={rangeEnd} onChange={(event) => setRangeEnd(event.target.value)} required /></Field>
        </>}
        {kelas && <div className="attendance-roster span-two">
          <div className="attendance-roster-heading"><b>Daftar siswa · {kelas}</b><span>{studentsInClass.length} siswa</span></div>
          <div className="search-field attendance-roster-search"><Search size={16} /><input value={rosterSearch} onChange={(event) => setRosterSearch(event.target.value)} placeholder="Cari nama siswa..." /></div>
          {filteredStudentsInClass.map((student) => <div className="attendance-roster-row" key={student.id}>
            <Field label="Nama siswa"><input className="field" value={student.nama} readOnly /></Field>
            <Field label="Status kehadiran" required><CustomSelect className="field" preferBelow value={statuses[student.id] || "Hadir"} onChange={(event) => setStatuses((current) => ({ ...current, [student.id]: event.target.value }))} ariaLabel={`Status kehadiran ${student.nama}`} options={["Hadir", "Izin", "Sakit", "Alpa"]} /></Field>
          </div>)}
          {!studentsInClass.length && <p className="muted">Tidak ada siswa aktif pada kelas ini.</p>}
          {studentsInClass.length > 0 && !filteredStudentsInClass.length && <p className="muted">Nama siswa tidak ditemukan.</p>}
        </div>}
      </div>
      <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy || !kelas || (!rangeMode ? !tanggal : (!rangeStart || !rangeEnd || rangeEnd < rangeStart)) || !studentsInClass.length}>{busy ? "Menyimpan..." : "Simpan Absensi"}</button></footer>
    </form>
  </Modal>;
}

function ScoreInput({ value, onChange, decimals = 2, placeholder = "0–100", ariaLabel }) {
  const pattern = decimals
    ? `[0-9]{1,3}([.,][0-9]{1,${decimals}})?`
    : "[0-9]{1,3}";
  const handleChange = (event) => {
    if (isValidScoreInput(event.target.value, decimals)) onChange({ target: { value: event.target.value } });
  };
  return <input className="field" type="text" inputMode="decimal" aria-label={ariaLabel} maxLength={3 + (decimals ? decimals + 1 : 0)} pattern={pattern} value={value ?? ""} onChange={handleChange} placeholder={placeholder} required />;
}

function SemesterModal({ student, subjects, semester, rows, busy, onClose, onSave }) {
  const [scores, setScores] = useState(subjects.map((subject) => semesterDraftScore(rows, subject.nama)));
  return <Modal title={`Nilai ${semester}`} onClose={onClose} wide><form onSubmit={(event) => { event.preventDefault(); onSave({ student, semester, scores, subjects }); }}><div className="modal-body semester-form-grid">
    <p className="semester-modal-student"><b>{student?.nama || "Siswa"}</b><span>NIS {student?.nis || "—"} · {student?.kelas || "—"}</span></p>
    {!subjects.length && <p className="muted span-two">Belum ada mata pelajaran. Tambahkan melalui tombol Mata Pelajaran sebelum mengisi nilai.</p>}
    {subjects.map((subject, index) => <Field label={subject.nama} required key={subject.id || subject.nama}><ScoreInput value={scores[index]} onChange={(event) => setScores(scores.map((score, current) => current === index ? event.target.value : score))} /></Field>)}
  </div><footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy || !student || !subjects.length}>{busy ? "Menyimpan..." : "Simpan Semester"}</button></footer></form></Modal>;
}

function SemesterViewModal({ student, subjects, semester, rows, onClose }) {
  const viewSubjects = [...subjects];
  const knownSubjects = new Set(viewSubjects.map((subject) => subject.nama.toLocaleLowerCase()));
  rows.forEach((item) => {
    const nama = String(item.mata_pelajaran || "").trim();
    const key = nama.toLocaleLowerCase();
    if (nama && !knownSubjects.has(key)) {
      viewSubjects.push({ id: `riwayat-${key}`, nama });
      knownSubjects.add(key);
    }
  });
  const scoreFor = (subject) => {
    const scores = rows.filter((item) => item.mata_pelajaran === subject).map((item) => item.nilai);
    return scores.length ? average(scores) : undefined;
  };
  const scores = viewSubjects.map((subject) => scoreFor(subject.nama)).filter((value) => value !== undefined);
  return <Modal title={`Rekap ${semester}`} onClose={onClose}>
    <div className="modal-body semester-view-body"><div className="semester-modal-student"><b>{student?.nama || "Siswa"}</b><span>NIS {student?.nis || "—"} · {student?.kelas || "—"}</span></div>
      <div className="semester-view-list">{viewSubjects.map((subject) => <div key={subject.id || subject.nama}><span>{subject.nama}</span><b>{scoreFor(subject.nama) === undefined ? "—" : formatScore(scoreFor(subject.nama))}</b></div>)}{!viewSubjects.length && <p className="muted">Belum ada nilai untuk semester ini.</p>}</div>
      <div className="semester-view-total"><span>Rata-rata semester</span><b>{scores.length ? formatScore(average(scores)) : "—"}</b></div>
    </div><footer className="modal-foot"><button className="button button-primary" onClick={onClose}>Tutup</button></footer>
  </Modal>;
}

function GradeModal({ record, presetStudent, students, subjects, classes, year, busy, onClose, onSave, onBulkSave }) {
  const linkedStudent = record ? resolveStudentForRecord(record, students) : null;
  const selectableStudents = students.filter(isActiveStudent);
  if (linkedStudent && !isActiveStudent(linkedStudent)) selectableStudents.unshift(linkedStudent);
  const initialStudent = linkedStudent || presetStudent || null;
  const [form, setForm] = useState({
    kelas: initialStudent?.kelas || record?.kelas || "",
    studentId: initialStudent?.id || "",
    mata_pelajaran: record?.mata_pelajaran || "",
    mataPelajaranId: subjects.find((subject) => subject.nama === record?.mata_pelajaran)?.id || record?.mataPelajaranId || "",
    jenis_nilai: record?.jenis_nilai || "Ujian Semester",
    nilai: record?.nilai ?? "",
    semester: record ? (record.semester?.startsWith("Semester 2") ? "Semester 2" : "Semester 1") : "",
  });
  const [scores, setScores] = useState({});
  const classNames = [...new Set(selectableStudents.map((student) => String(student.kelas || "").trim()).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right, "id", { numeric: true }));
  const studentsInClass = selectableStudents.filter((student) => String(student.kelas || "").trim() === form.kelas);
  const classRecord = classes.find((item) => String(item.nama || "").trim() === form.kelas && item.tahunPelajaran === year)
    || classes.find((item) => String(item.nama || "").trim() === form.kelas);
  const gradeLevel = classRecord?.tingkat || "";
  const classSubjects = getSubjectsForClassLevel(subjects, gradeLevel);
  const recordedSubject = subjects.find((subject) => subject.nama === record?.mata_pelajaran);
  const editSubjects = record?.mata_pelajaran && !classSubjects.some((subject) => subject.nama === record.mata_pelajaran)
    ? [...classSubjects, recordedSubject || { id: record.mataPelajaranId || "", nama: record.mata_pelajaran }]
    : classSubjects;
  const change = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const changeClass = (event) => {
    setForm((current) => ({ ...current, kelas: event.target.value, studentId: "", mata_pelajaran: "", mataPelajaranId: "" }));
    setScores({});
  };
  const changeStudent = (event) => {
    setForm((current) => ({ ...current, studentId: event.target.value }));
    setScores({});
  };
  const changeSubject = (event) => {
    const mata_pelajaran = event.target.value;
    const subject = subjects.find((item) => item.nama === mata_pelajaran);
    setForm((current) => ({ ...current, mata_pelajaran, mataPelajaranId: subject?.id || "" }));
  };
  const submit = (event) => {
    event.preventDefault();
    if (record) {
      onSave({
        ...form,
        nilai: parseScoreInput(form.nilai),
        semester: makeSemester(form.semester.slice(-1), year),
        tahunPelajaran: year,
      });
      return;
    }
    const student = studentsInClass.find((item) => item.id === form.studentId);
    if (!student) return;
    onBulkSave({
      student,
      semester: form.semester,
      subjects: classSubjects,
      scores: classSubjects.map((subject) => scores[subject.id || subject.nama] ?? ""),
    });
  };
  const titleForSubject = (subject) => subject.jenjangKelas?.length
    ? `${subject.nama} · ${subject.jenjangKelas.join(", ")}`
    : subject.nama;
  return <Modal title={record ? "Edit nilai semester" : "Input nilai semester"} onClose={onClose} wide>
    <form onSubmit={submit}>
      <div className="modal-body form-grid">
        <Field label="Kelas" required><CustomSelect className="field" value={form.kelas} onChange={changeClass} required ariaLabel="Pilih kelas" placeholder="Pilih kelas" disabled={!classNames.length || Boolean(presetStudent)} options={[{ value: "", label: "Pilih kelas", disabled: true }, ...classNames]} /></Field>
        <Field label="Cari nama siswa" required><CustomSelect className="field" value={form.studentId} onChange={changeStudent} required ariaLabel="Cari nama siswa" placeholder={form.kelas ? "Cari nama siswa" : "Pilih kelas terlebih dahulu"} disabled={!studentsInClass.length || Boolean(presetStudent)} searchable options={[{ value: "", label: "Cari nama siswa", disabled: true }, ...studentsInClass.map((student) => ({ value: student.id, label: `${student.nama} · ${student.kelas}${isActiveStudent(student) ? "" : " · Arsip"}` }))]} /></Field>
        <Field label="Semester" required><CustomSelect className="field" value={form.semester} onChange={(event) => { change("semester")(event); setScores({}); }} required ariaLabel="Semester" placeholder="Pilih semester" options={[{ value: "", label: "Pilih semester", disabled: true }, "Semester 1", "Semester 2"]} /></Field>
        {record ? <>
          <Field label="Nama mapel" required><CustomSelect className="field" value={form.mata_pelajaran} onChange={changeSubject} required ariaLabel="Nama mapel" placeholder="Pilih mapel" options={[{ value: "", label: "Pilih mapel", disabled: true }, ...editSubjects.map((subject) => ({ value: subject.nama, label: `${subject.nama}${classSubjects.some((item) => item.nama === subject.nama) ? "" : " · riwayat"}` }))]} /></Field>
          <Field label="Nilai (0–100)" required><ScoreInput value={form.nilai} decimals={1} placeholder="Contoh: 85,5" onChange={change("nilai")} /></Field>
        </> : form.studentId && form.semester ? classSubjects.length ? <div className="grade-bulk-subject-list span-two">
          <div className="grade-bulk-subject-row grade-bulk-subject-heading"><b>Nama mapel</b><b>Nilai (0–100)</b></div>
          {classSubjects.map((subject) => <div className="grade-bulk-subject-row" key={subject.id || subject.nama}>
            <span title={titleForSubject(subject)}>{subject.nama}</span>
            <ScoreInput ariaLabel={`Nilai ${subject.nama}`} value={scores[subject.id || subject.nama] ?? ""} decimals={2} placeholder="Contoh: 85,5" onChange={(event) => setScores((current) => ({ ...current, [subject.id || subject.nama]: event.target.value }))} />
          </div>)}
        </div> : <p className="grade-entry-message span-two">{gradeLevel ? `Belum ada mapel yang ditetapkan untuk jenjang ${gradeLevel}.` : `Jenjang untuk kelas ${form.kelas} belum diatur pada Data Kelas.`}</p>
          : null}
      </div>
      <footer className="modal-foot"><button type="button" className="button button-quiet" onClick={onClose}>Batal</button><button className="button button-primary" disabled={busy || (record ? !editSubjects.length : !form.studentId || !form.semester || !classSubjects.length)}>{busy ? "Menyimpan..." : "Simpan Nilai"}</button></footer>
    </form>
  </Modal>;
}

function Field({ label, required, children }) {
  return <label className="field-wrap"><span className="field-label">{label}{required && <i> *</i>}</span>{children}</label>;
}

function formatThousandsInput(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function getStudentProfileFieldValue(field, record) {
  const value = String(record?.[field.key] ?? "");
  return field.numericFormat === "thousands" ? formatThousandsInput(value) : value;
}

function sanitizeStudentProfileInput(field, value) {
  const input = String(value ?? "");
  if (field.numericOnly) {
    const digits = input.replace(/\D/g, "");
    return field.exactLength ? digits.slice(0, field.exactLength) : digits;
  }
  if (field.numericFormat === "decimal") {
    const [integer, ...fraction] = input.replace(/,/g, ".").replace(/[^\d.]/g, "").split(".");
    return fraction.length ? `${integer}.${fraction.join("")}` : integer;
  }
  if (field.numericFormat === "thousands") return formatThousandsInput(input);
  return input;
}

function StudentProfileFieldInput({ field, value, onChange }) {
  if (field.multiline) {
    return <textarea className="field field-textarea" rows={3} value={value} onChange={onChange} />;
  }
  if (field.type === "date") {
    return <DatePicker ariaLabel={field.label} value={value} onChange={onChange} />;
  }
  if (field.options) {
    return <CustomSelect
      className="field"
      value={value}
      onChange={onChange}
      ariaLabel={field.label}
      placeholder={`Pilih ${field.label.toLocaleLowerCase("id")}`}
      options={[{ value: "", label: `Pilih ${field.label.toLocaleLowerCase("id")}`, disabled: true }, ...field.options]}
    />;
  }
  const pattern = field.exactLength
    ? `[0-9]{${field.exactLength}}`
    : field.numericOnly
      ? "[0-9]*"
      : field.numericFormat === "decimal"
        ? "[0-9]+([.,][0-9]+)?"
        : field.numericFormat === "thousands"
          ? "[0-9.]*"
          : field.pattern;
  return <input
    className="field"
    type={field.type || "text"}
    inputMode={field.inputMode}
    maxLength={field.exactLength}
    pattern={pattern}
    value={value}
    onChange={onChange}
  />;
}

async function compressImage(file) {
  const image = await createImageBitmap(file);
  try {
    const maxBytes = 250 * 1024;
    const qualities = [0.82, 0.72, 0.62, 0.52, 0.42, 0.32];
    let maxDimension = Math.min(1440, Math.max(image.width, image.height));
    while (true) {
      const cropUnits = Math.max(1, Math.floor(maxDimension / 4));
      const canvas = document.createElement("canvas");
      canvas.width = cropUnits * 3;
      canvas.height = cropUnits * 4;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Peramban tidak dapat memproses foto.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of qualities) {
        const blob = await new Promise((resolve, reject) => canvas.toBlob(
          (result) => result ? resolve(result) : reject(new Error("Kompresi foto gagal.")),
          "image/jpeg",
          quality,
        ));
        if (blob.size <= maxBytes) return blob;
      }
      if (maxDimension <= 256) break;
      maxDimension = Math.max(256, Math.floor(maxDimension * 0.82));
    }
    throw new Error("Foto tidak dapat dikompresi hingga maksimal 250 KB.");
  } finally {
    image.close();
  }
}

createRoot(document.getElementById("root")).render(<App />);
