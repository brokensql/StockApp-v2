import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  Store,
  Trash2,
  Camera,
  Loader2,
  Download,
  Upload,
  ShieldCheck,
  AlertTriangle,
  ChevronRight,
} from 'lucide-react';
import { toast } from 'sonner';
import { UserProfile, BackupSummary } from '../types';
import {
  saveProfileImage,
  getProfileImage,
} from '../utils/imageStorage';
import {
  saveBackupFile,
  restoreBackupFromFile,
  applyRestorePayload,
} from '../utils/backup';
import { StorageHealthModal } from './StorageHealthModal';
import { BackupReminderModal } from './BackupReminderModal';

interface ProfileScreenProps {
  profile?: UserProfile;
  onUpdateProfile?: (profile: UserProfile) => void;
  onResetAllData?: () => void;
}

/**
 * Formats user input as a standard 9 to 12 digit Tax Identification Number (TIN).
 * Strictly caps raw digits at 12 to prevent excessive numbers.
 */
function formatTINInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 12);
  if (!digits) return '';

  const parts: string[] = [];
  if (digits.length > 0) parts.push(digits.slice(0, 3));
  if (digits.length > 3) parts.push(digits.slice(3, 6));
  if (digits.length > 6) parts.push(digits.slice(6, 9));
  if (digits.length > 9) parts.push(digits.slice(9, 12));

  return parts.join('-');
}

const DEFAULT_PROFILE: UserProfile = {
  ownerName: 'Store Owner',
  storeName: 'My Store',
  tinNumber: '',
  email: '',
  phone: '',
  address: '',
  businessType: 'Retail & Grocery',
  currency: 'PHP (₱)',
};

const BUSINESS_TYPES = [
  'Retail & Grocery',
  'Sari-Sari Store',
  'Supermarket & Convenience',
  'Bakery & Food Stand',
  'Wholesale & Distribution',
  'General Merchandising',
];

type EditableField = 'storeName' | 'ownerName' | 'businessType' | 'tinNumber';

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  profile = DEFAULT_PROFILE,
  onUpdateProfile,
  onResetAllData,
}) => {
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [formData, setFormData] = useState<UserProfile>(profile);
  const [editingField, setEditingField] = useState<EditableField | null>(null);
  const [tempValue, setTempValue] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupSummary | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [showHealthModal, setShowHealthModal] = useState(false);
  const [showResetBackupReminder, setShowResetBackupReminder] = useState(false);
  const [showRestoreBackupReminder, setShowRestoreBackupReminder] = useState(false);

  // Sync formData when profile prop changes
  useEffect(() => {
    setFormData(profile);
  }, [profile]);

  // Load offline profile image if not attached
  useEffect(() => {
    if (!formData.avatarUrl) {
      getProfileImage()
        .then((avatar) => {
          if (avatar) {
            setFormData((prev) => ({ ...prev, avatarUrl: avatar }));
          }
        })
        .catch(() => {});
    }
  }, []);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (PNG, JPG, WebP).');
      return;
    }

    try {
      setIsUploadingPhoto(true);
      const dataUrl = await saveProfileImage(file);
      const updated: UserProfile = {
        ...formData,
        avatarUrl: dataUrl,
      };
      setFormData(updated);
      if (onUpdateProfile) {
        onUpdateProfile(updated);
      }
      toast.success('Photo updated');
    } catch (err) {
      console.error('Failed to save profile photo:', err);
      toast.error('Failed to save photo.');
    } finally {
      setIsUploadingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleStartEdit = (field: EditableField) => {
    setEditingField(field);
    setTempValue(formData[field] || '');
  };

  const handleSaveField = (field: EditableField) => {
    const trimmed = tempValue.trim();
    if (field === 'storeName' && !trimmed) {
      toast.error('Store name cannot be empty.');
      return;
    }

    if (field === 'tinNumber' && trimmed) {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length > 0 && digits.length < 9) {
        toast.error('TIN must be 9 or 12 digits (e.g. 000-123-456).');
        return;
      }
    }

    const finalValue =
      field === 'tinNumber'
        ? trimmed
          ? formatTINInput(trimmed.replace(/\D/g, '').slice(0, 12))
          : ''
        : trimmed || (field === 'ownerName' ? 'Store Owner' : formData[field]);

    const updated: UserProfile = {
      ...formData,
      [field]: finalValue,
    };
    setFormData(updated);
    if (onUpdateProfile) {
      onUpdateProfile(updated);
    }
    setEditingField(null);
    toast.success(field === 'tinNumber' ? (trimmed ? 'TIN updated' : 'TIN cleared') : 'Updated');
  };

  const handleExportBackup = async () => {
    try {
      setIsExporting(true);
      const savedPath = await saveBackupFile();
      toast.success(`Backup saved: ${savedPath}`);
    } catch (err) {
      console.error('Failed to export backup:', err);
      toast.error('Failed to export backup file.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const summary = await restoreBackupFromFile(file);
      setPendingRestore(summary);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Invalid backup file.';
      toast.error(message);
    } finally {
      if (restoreFileInputRef.current) {
        restoreFileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore || !pendingRestore.backupData) return;
    try {
      setIsRestoring(true);
      await applyRestorePayload(pendingRestore.backupData);
      setTimeout(() => {
        setIsRestoring(false);
        toast.warning('Restore applied. Please reopen the app.');
      }, 5000);
    } catch (err: unknown) {
      console.error('Restore failed:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to restore backup.');
      setIsRestoring(false);
    }
  };

  return (
    <motion.div
      id="profile-screen-view"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto px-5 pt-2"
      style={{ paddingBottom: 'calc(6.75rem + env(safe-area-inset-bottom, 0px))' }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoUpload}
        className="hidden"
        aria-hidden="true"
      />
      <input
        ref={restoreFileInputRef}
        type="file"
        accept="application/json,.json"
        onChange={handleSelectRestoreFile}
        className="hidden"
        aria-hidden="true"
      />

      {/* Open Store Identity Header (green theme, no enclosing card) */}
      <div className="flex flex-col items-center text-center pt-3 pb-7">
        <div className="relative mb-3.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploadingPhoto}
            aria-label="Change store photo"
            className="w-[88px] h-[88px] rounded-full bg-[#E8F3E8] ring-4 ring-white shadow-[0_8px_24px_rgba(47,125,50,0.14)] overflow-hidden flex items-center justify-center text-[#2F7D32] transition-transform active:scale-95 cursor-pointer relative group focus-visible:outline-none focus-visible:ring-[#2F7D32]"
          >
            {formData.avatarUrl ? (
              <img
                src={formData.avatarUrl}
                alt={formData.storeName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover select-none"
              />
            ) : (
              <Store size={36} strokeWidth={1.8} className="text-[#2F7D32]" />
            )}
            <div className="absolute inset-0 bg-[#2F7D32]/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <Camera size={20} className="text-white" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploadingPhoto}
            aria-label="Upload store photo"
            className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#2F7D32] hover:bg-[#256B29] text-white flex items-center justify-center shadow-sm ring-2 ring-white cursor-pointer transition-colors active:scale-95"
          >
            {isUploadingPhoto ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Camera size={13} strokeWidth={2.2} />
            )}
          </button>
        </div>

        <h2 className="text-[22px] font-bold text-[#202522] tracking-[-0.02em] leading-snug text-balance">
          {formData.storeName || 'My Store'}
        </h2>
        <p className="text-[13px] text-[#68716C] mt-1 font-medium">
          <span>{formData.ownerName || 'Store Owner'}</span>
          <span className="mx-1.5 text-[#C3C9C4]" aria-hidden="true">·</span>
          <span>{formData.businessType || 'Retail & Grocery'}</span>
        </p>
      </div>

      {/* Two Clean Grouped Sections */}
      <div className="space-y-6">
        {/* Section 1: Store Details */}
        <section aria-label="Store details">
          <h3 className="text-[12.5px] font-semibold text-[#68716C] px-1 mb-2">
            Store details
          </h3>

          <div className="bg-white border border-[#E1E6E2] rounded-3xl px-4 divide-y divide-[#EEF1EE]">
            {/* Store Name */}
            <div className="py-3.5">
              {editingField === 'storeName' ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor="profile-store-name-input"
                      className="text-[11.5px] font-medium text-[#2F7D32] block mb-1"
                    >
                      Store name
                    </label>
                    <input
                      id="profile-store-name-input"
                      type="text"
                      autoFocus
                      value={tempValue}
                      onChange={(e) => setTempValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveField('storeName');
                        if (e.key === 'Escape') setEditingField(null);
                      }}
                      className="w-full bg-transparent border-b-[1.5px] border-[#2F7D32] pb-1 text-[14.5px] font-semibold text-[#202522] focus:outline-none placeholder:text-[#929A95]"
                      placeholder="Enter store name"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 pt-4">
                    <button
                      type="button"
                      onClick={() => setEditingField(null)}
                      className="h-9 px-3 text-[12.5px] font-medium text-[#68716C] hover:text-[#202522] rounded-xl hover:bg-[#F4F6F4] transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveField('storeName')}
                      className="h-9 px-3.5 bg-[#2F7D32] hover:bg-[#256B29] text-white text-[12.5px] font-semibold rounded-xl active:scale-95 transition-all cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 min-h-[44px]">
                  <div className="min-w-0 flex-1">
                    <span className="text-[12px] font-medium text-[#68716C] block">
                      Store name
                    </span>
                    <span className="text-[14.5px] font-semibold text-[#202522] truncate block mt-0.5">
                      {formData.storeName || 'My Store'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStartEdit('storeName')}
                    className="h-9 px-3 text-[13px] font-semibold text-[#2F7D32] hover:bg-[#E8F3E8] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>

            {/* Owner */}
            <div className="py-3.5">
              {editingField === 'ownerName' ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor="profile-owner-name-input"
                      className="text-[11.5px] font-medium text-[#2F7D32] block mb-1"
                    >
                      Owner
                    </label>
                    <input
                      id="profile-owner-name-input"
                      type="text"
                      autoFocus
                      value={tempValue}
                      onChange={(e) => setTempValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveField('ownerName');
                        if (e.key === 'Escape') setEditingField(null);
                      }}
                      className="w-full bg-transparent border-b-[1.5px] border-[#2F7D32] pb-1 text-[14.5px] font-semibold text-[#202522] focus:outline-none placeholder:text-[#929A95]"
                      placeholder="Enter owner name"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 pt-4">
                    <button
                      type="button"
                      onClick={() => setEditingField(null)}
                      className="h-9 px-3 text-[12.5px] font-medium text-[#68716C] hover:text-[#202522] rounded-xl hover:bg-[#F4F6F4] transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveField('ownerName')}
                      className="h-9 px-3.5 bg-[#2F7D32] hover:bg-[#256B29] text-white text-[12.5px] font-semibold rounded-xl active:scale-95 transition-all cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 min-h-[44px]">
                  <div className="min-w-0 flex-1">
                    <span className="text-[12px] font-medium text-[#68716C] block">
                      Owner
                    </span>
                    <span className="text-[14.5px] font-semibold text-[#202522] truncate block mt-0.5">
                      {formData.ownerName || 'Store Owner'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStartEdit('ownerName')}
                    className="h-9 px-3 text-[13px] font-semibold text-[#2F7D32] hover:bg-[#E8F3E8] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>

            {/* Business Type */}
            <div className="py-3.5">
              {editingField === 'businessType' ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor="profile-business-type-select"
                      className="text-[11.5px] font-medium text-[#2F7D32] block mb-1"
                    >
                      Business type
                    </label>
                    <select
                      id="profile-business-type-select"
                      autoFocus
                      value={formData.businessType}
                      onChange={(e) => {
                        const val = e.target.value;
                        const updated: UserProfile = {
                          ...formData,
                          businessType: val,
                        };
                        setFormData(updated);
                        if (onUpdateProfile) {
                          onUpdateProfile(updated);
                        }
                        setEditingField(null);
                        toast.success('Business type updated');
                      }}
                      className="w-full bg-transparent border-b-[1.5px] border-[#2F7D32] pb-1 text-[14.5px] font-semibold text-[#202522] focus:outline-none cursor-pointer"
                    >
                      {BUSINESS_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="shrink-0 pt-4">
                    <button
                      type="button"
                      onClick={() => setEditingField(null)}
                      className="h-9 px-3 text-[12.5px] font-semibold text-[#2F7D32] hover:bg-[#E8F3E8] rounded-xl transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 min-h-[44px]">
                  <div className="min-w-0 flex-1">
                    <span className="text-[12px] font-medium text-[#68716C] block">
                      Business type
                    </span>
                    <span className="text-[14.5px] font-semibold text-[#202522] truncate block mt-0.5">
                      {formData.businessType || 'Retail & Grocery'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStartEdit('businessType')}
                    className="h-9 px-3 text-[13px] font-semibold text-[#2F7D32] hover:bg-[#E8F3E8] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    Edit
                  </button>
                </div>
              )}
            </div>

            {/* TIN Number */}
            <div className="py-3.5">
              {editingField === 'tinNumber' ? (
                <div>
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <label
                        htmlFor="profile-tin-input"
                        className="text-[11.5px] font-medium text-[#2F7D32] truncate"
                      >
                        TIN number
                      </label>
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          tempValue.replace(/\D/g, '').length >= 12
                            ? 'text-[#2F7D32] font-semibold'
                            : 'text-[#68716C]'
                        }`}
                      >
                        {tempValue.replace(/\D/g, '').length}/12
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingField(null)}
                        className="h-9 px-3 text-[12.5px] font-medium text-[#68716C] hover:text-[#202522] rounded-xl hover:bg-[#F4F6F4] transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveField('tinNumber')}
                        className="h-9 px-3.5 bg-[#2F7D32] hover:bg-[#256B29] text-white text-[12.5px] font-semibold rounded-xl active:scale-95 transition-all cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>

                  <input
                    id="profile-tin-input"
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    maxLength={15}
                    value={tempValue}
                    onChange={(e) => {
                      const inputDigits = e.target.value.replace(/\D/g, '').slice(0, 12);
                      setTempValue(formatTINInput(inputDigits));
                    }}
                    onKeyDown={(e) => {
                      const currentDigits = tempValue.replace(/\D/g, '');
                      const isDigit = /^\d$/.test(e.key);
                      const hasSelection =
                        typeof window !== 'undefined' && !!window.getSelection()?.toString();
                      if (isDigit && currentDigits.length >= 12 && !hasSelection) {
                        e.preventDefault();
                        return;
                      }
                      if (e.key === 'Enter') handleSaveField('tinNumber');
                      if (e.key === 'Escape') setEditingField(null);
                    }}
                    className="w-full bg-transparent border-b-[1.5px] border-[#2F7D32] pb-1 pt-0.5 text-[14.5px] font-semibold font-mono tracking-wide text-[#202522] tabular-nums focus:outline-none placeholder:text-[#929A95]"
                    placeholder="000-000-000-000"
                  />

                  <div className="flex items-center justify-between text-[11.5px] text-[#68716C] mt-1.5">
                    <span>9 to 12 digits (e.g. 123-456-789-000)</span>
                    {tempValue.trim() && (
                      <button
                        type="button"
                        onClick={() => setTempValue('')}
                        className="font-medium text-[#D94841] hover:underline transition-colors cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 min-h-[44px]">
                  <div className="min-w-0 flex-1">
                    <span className="text-[12px] font-medium text-[#68716C] block">
                      Tax Identification Number (TIN)
                    </span>
                    {formData.tinNumber ? (
                      <span className="text-[14.5px] font-semibold text-[#202522] font-mono tracking-tight tabular-nums truncate block mt-0.5">
                        {formData.tinNumber}
                      </span>
                    ) : (
                      <span className="text-[13.5px] text-[#929A95] block mt-0.5">
                        Not set
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleStartEdit('tinNumber')}
                    className="h-9 px-3 text-[13px] font-semibold text-[#2F7D32] hover:bg-[#E8F3E8] rounded-xl active:scale-95 transition-all cursor-pointer shrink-0"
                  >
                    {formData.tinNumber ? 'Edit' : 'Add'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Data & Storage (single unified surface combining Storage, Backups, and Health) */}
        <section aria-label="Data and storage">
          <h3 className="text-[12.5px] font-semibold text-[#68716C] px-1 mb-2">
            Data &amp; storage
          </h3>

          <div className="bg-white border border-[#E1E6E2] rounded-3xl overflow-hidden divide-y divide-[#EEF1EE]">
            {/* Export Backup */}
            <button
              type="button"
              onClick={handleExportBackup}
              disabled={isExporting}
              className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#E8F3E8]/45 active:bg-[#E8F3E8]/80 transition-colors cursor-pointer disabled:opacity-60 text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                  {isExporting ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <Download size={18} strokeWidth={2.1} />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-[#202522] leading-snug truncate">
                    Export backup
                  </p>
                  <p className="text-[12px] text-[#68716C] mt-0.5 truncate">
                    Save a copy of your store data
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-[#929A95] shrink-0" />
            </button>

            {/* Restore Backup */}
            <button
              type="button"
              onClick={() => restoreFileInputRef.current?.click()}
              disabled={isRestoring}
              className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#E8F3E8]/45 active:bg-[#E8F3E8]/80 transition-colors cursor-pointer disabled:opacity-60 text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                  {isRestoring ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : (
                    <Upload size={18} strokeWidth={2.1} />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-[#202522] leading-snug truncate">
                    Restore backup
                  </p>
                  <p className="text-[12px] text-[#68716C] mt-0.5 truncate">
                    Load data from a saved file
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-[#929A95] shrink-0" />
            </button>

            {/* Storage Health & Offline Status */}
            <button
              type="button"
              onClick={() => setShowHealthModal(true)}
              className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#E8F3E8]/45 active:bg-[#E8F3E8]/80 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E8F3E8] text-[#2F7D32] flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} strokeWidth={2.1} />
                </div>
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-[#202522] leading-snug truncate">
                    Storage health
                  </p>
                  <p className="text-[12px] text-[#68716C] mt-0.5 truncate">
                    Stored locally · Works offline
                  </p>
                </div>
              </div>
              <ChevronRight size={18} className="text-[#929A95] shrink-0" />
            </button>
          </div>

          {/* Pending Restore Preview */}
          {pendingRestore && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="mt-3 p-4 bg-white border border-[#E1E6E2] rounded-2xl space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle size={16} className="text-[#C88412] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-[#202522] truncate">
                      {pendingRestore.storeName}
                    </p>
                    <p className="text-[12px] text-[#68716C] mt-0.5 tabular-nums">
                      {pendingRestore.productCount} items · {pendingRestore.salesCount} sales
                      {(pendingRestore.loanCount || 0) > 0
                        ? ` · ${pendingRestore.loanCount} loans`
                        : ''}
                      {(pendingRestore.expenseCount || 0) > 0
                        ? ` · ${pendingRestore.expenseCount} expenses`
                        : ''}
                      {(pendingRestore.noteCount || 0) > 0
                        ? ` · ${pendingRestore.noteCount} notes`
                        : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingRestore(null)}
                  disabled={isRestoring}
                  className="flex-1 h-10 rounded-xl border border-[#E1E6E2] text-[13px] font-medium text-[#202522] hover:bg-[#F4F6F4] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setShowRestoreBackupReminder(true)}
                  disabled={isRestoring}
                  className="flex-1 h-10 rounded-xl bg-[#2F7D32] hover:bg-[#256B29] text-white text-[13px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isRestoring ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>Restoring...</span>
                    </>
                  ) : (
                    <span>Apply restore</span>
                  )}
                </button>
              </div>
            </motion.div>
          )}
        </section>

        {/* Quiet Destructive Reset Action (no container) */}
        {onResetAllData && (
          <div className="pt-1 flex justify-center">
            <button
              id="clear-all-data-button"
              type="button"
              onClick={() => setShowResetBackupReminder(true)}
              className="h-11 px-5 rounded-xl text-[13.5px] font-medium text-[#D94841] hover:bg-[#FDF0EF] active:bg-[#FADBD8] transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 size={15} strokeWidth={2} />
              <span>Reset all data</span>
            </button>
          </div>
        )}
      </div>

      {/* Storage Health Check Modal */}
      <StorageHealthModal
        isOpen={showHealthModal}
        onClose={() => setShowHealthModal(false)}
      />

      {/* Backup Reminder for Factory Reset */}
      <BackupReminderModal
        isOpen={showResetBackupReminder}
        title="Reset all data"
        description="This will clear your products and sales history from this device."
        destructiveActionLabel="Yes, Reset Everything"
        onProceed={() => {
          setShowResetBackupReminder(false);
          if (onResetAllData) {
            onResetAllData();
            toast.success('All data has been reset.');
          }
        }}
        onCancel={() => setShowResetBackupReminder(false)}
      />

      {/* Backup Reminder for Restore Overwrite */}
      <BackupReminderModal
        isOpen={showRestoreBackupReminder}
        title="Restore database"
        description="Restoring will replace current records with the selected backup file."
        destructiveActionLabel="Yes, Restore Now"
        onProceed={() => {
          setShowRestoreBackupReminder(false);
          handleConfirmRestore();
        }}
        onCancel={() => setShowRestoreBackupReminder(false)}
      />
    </motion.div>
  );
};
