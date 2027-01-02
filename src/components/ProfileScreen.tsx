import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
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
  Globe,
  User,
  Briefcase,
  FileText,
  ArrowLeft,
  SlidersHorizontal,
  Database,
  Shield,
  Phone,
  MapPin,
  Banknote,
  EyeOff,
  HardDrive,
  Receipt,
  Package,
  HelpCircle,
  Info,
  MessageSquare,
  ScanLine,
  Minus,
  Plus,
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
import {
  DEFAULT_LOW_STOCK_KEY,
  HIDE_SALES_DEFAULT_KEY,
  RECEIPT_MESSAGE_KEY,
  SHOW_TIN_ON_RECEIPT_KEY,
} from '../utils/storageKeys';
import { StorageHealthModal } from './StorageHealthModal';
import { BackupReminderModal } from './BackupReminderModal';
import { useLanguage } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

export type ProfileSection =
  | 'menu'
  | 'store'
  | 'preferences'
  | 'receipts'
  | 'inventory'
  | 'data'
  | 'help'
  | 'privacy'
  | 'about';

interface ProfileScreenProps {
  profile?: UserProfile;
  onUpdateProfile?: (profile: UserProfile) => void;
  onResetAllData?: () => void;
  activeSection?: ProfileSection;
  onChangeSection?: (section: ProfileSection) => void;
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

const BUSINESS_TYPE_LABEL_KEYS: Record<string, TranslationKey> = {
  'Retail & Grocery': 'profile.businessType.retailGrocery',
  'Sari-Sari Store': 'profile.businessType.sariSari',
  'Supermarket & Convenience': 'profile.businessType.supermarket',
  'Bakery & Food Stand': 'profile.businessType.bakery',
  'Wholesale & Distribution': 'profile.businessType.wholesale',
  'General Merchandising': 'profile.businessType.general',
};

type EditableField =
  | 'storeName'
  | 'ownerName'
  | 'businessType'
  | 'phone'
  | 'address'
  | 'tinNumber';

const CARD_CLASS =
  'bg-white border border-[#E5E8E5] rounded-[14px] shadow-[0_2px_10px_rgba(32,37,34,0.02)] overflow-hidden divide-y divide-[#EEF0EE]';

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  profile = DEFAULT_PROFILE,
  onUpdateProfile,
  onResetAllData,
  activeSection: controlledSection,
  onChangeSection,
}) => {
  const { language, setLanguage, t } = useLanguage();
  const [internalSection, setInternalSection] = useState<ProfileSection>('menu');
  const activeSection = controlledSection ?? internalSection;
  const setActiveSection = (section: ProfileSection) => {
    setEditingField(null);
    setIsEditingReceiptMsg(false);
    if (onChangeSection) {
      onChangeSection(section);
    } else {
      setInternalSection(section);
    }
  };
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [formData, setFormData] = useState<UserProfile>(profile);
  const [editingField, setEditingField] = useState<EditableField | null>(null);
  const [tempValue, setTempValue] = useState('');

  // Local preference states
  const [hideSalesDefault, setHideSalesDefault] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HIDE_SALES_DEFAULT_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [showTinOnReceipt, setShowTinOnReceipt] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SHOW_TIN_ON_RECEIPT_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [receiptMessage, setReceiptMessage] = useState<string>(() => {
    try {
      return localStorage.getItem(RECEIPT_MESSAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [isEditingReceiptMsg, setIsEditingReceiptMsg] = useState(false);
  const [tempReceiptMsg, setTempReceiptMsg] = useState('');
  const [defaultLowStock, setDefaultLowStock] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(DEFAULT_LOW_STOCK_KEY));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 999) {
        return Math.floor(saved);
      }
      return 5;
    } catch {
      return 5;
    }
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<BackupSummary | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [showHealthModal, setShowHealthModal] = useState(false);
  const [showResetBackupReminder, setShowResetBackupReminder] = useState(false);
  const [showRestoreBackupReminder, setShowRestoreBackupReminder] = useState(false);

  const isUsd = Boolean(formData.currency?.includes('$'));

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
      toast.error(t('profile.photoError'));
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
      toast.success(t('profile.photoUpdated'));
    } catch (err) {
      console.error('Failed to save profile photo:', err);
      toast.error(t('profile.photoError'));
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
      toast.error(t('profile.storeNamePlaceholder'));
      return;
    }

    if (field === 'tinNumber' && trimmed) {
      const digits = trimmed.replace(/\D/g, '');
      if (digits.length > 0 && digits.length < 9) {
        toast.error(
          language === 'fil'
            ? 'Ang TIN ay dapat 9 o 12 na numero (hal. 000-123-456).'
            : 'TIN must be 9 or 12 digits (e.g. 000-123-456).'
        );
        return;
      }
    }

    const finalValue =
      field === 'tinNumber'
        ? trimmed
          ? formatTINInput(trimmed.replace(/\D/g, '').slice(0, 12))
          : ''
        : trimmed ||
          (field === 'ownerName'
            ? 'Store Owner'
            : field === 'phone' || field === 'address'
            ? ''
            : formData[field]);

    const updated: UserProfile = {
      ...formData,
      [field]: finalValue,
    };
    setFormData(updated);
    if (onUpdateProfile) {
      onUpdateProfile(updated);
    }
    setEditingField(null);
    toast.success(t('profile.saved'));
  };

  const handleSetCurrency = (nextCurrency: 'PHP (₱)' | 'USD ($)') => {
    if (formData.currency === nextCurrency) return;
    const updated: UserProfile = {
      ...formData,
      currency: nextCurrency,
    };
    setFormData(updated);
    if (onUpdateProfile) {
      onUpdateProfile(updated);
    }
    toast.success(t('profile.saved'));
  };

  const handleToggleHideSalesDefault = () => {
    const next = !hideSalesDefault;
    setHideSalesDefault(next);
    try {
      localStorage.setItem(HIDE_SALES_DEFAULT_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
    toast.success(t('profile.saved'));
  };

  const handleToggleShowTinOnReceipt = () => {
    const next = !showTinOnReceipt;
    setShowTinOnReceipt(next);
    try {
      localStorage.setItem(SHOW_TIN_ON_RECEIPT_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
    toast.success(t('profile.saved'));
  };

  const handleSaveReceiptMessage = () => {
    const trimmed = tempReceiptMsg.trim().slice(0, 120);
    setReceiptMessage(trimmed);
    try {
      if (trimmed) {
        localStorage.setItem(RECEIPT_MESSAGE_KEY, trimmed);
      } else {
        localStorage.removeItem(RECEIPT_MESSAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
    setIsEditingReceiptMsg(false);
    toast.success(t('profile.saved'));
  };

  const handleUpdateLowStock = (nextValue: number) => {
    const clamped = Math.max(0, Math.min(999, Math.floor(nextValue)));
    setDefaultLowStock(clamped);
    try {
      localStorage.setItem(DEFAULT_LOW_STOCK_KEY, String(clamped));
    } catch {
      // Ignore storage errors
    }
  };

  const handleExportBackup = async () => {
    try {
      setIsExporting(true);
      const savedPath = await saveBackupFile();
      toast.success(`${t('profile.exportSuccess')}: ${savedPath}`);
    } catch (err) {
      console.error('Failed to export backup:', err);
      toast.error(t('profile.exportError'));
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
      const message = err instanceof Error ? err.message : t('profile.restoreError');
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
        toast.warning(
          language === 'fil'
            ? 'Na-restore na. Pakibuksan ulit ang app.'
            : 'Restore applied. Please reopen the app.'
        );
      }, 5000);
    } catch (err: unknown) {
      console.error('Restore failed:', err);
      toast.error(err instanceof Error ? err.message : t('profile.restoreError'));
      setIsRestoring(false);
    }
  };

  const formatBusinessTypeLabel = (value: string) => {
    const key = BUSINESS_TYPE_LABEL_KEYS[value];
    return key ? t(key) : value;
  };

  const goBackToMenu = () => {
    setEditingField(null);
    setIsEditingReceiptMsg(false);
    setActiveSection('menu');
  };

  const renderMenuRow = ({
    id,
    icon,
    title,
    subtitle,
    onClick,
  }: {
    id: string;
    icon: React.ReactNode;
    title: string;
    subtitle: string;
    onClick: () => void;
  }) => (
    <button
      id={id}
      type="button"
      onClick={onClick}
      className="w-full px-4 py-4 min-h-[60px] flex items-center justify-between gap-3.5 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer text-left"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-[14.5px] font-semibold text-[#141715] leading-snug truncate">
            {title}
          </p>
          <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
            {subtitle}
          </p>
        </div>
      </div>
      <ChevronRight size={18} className="text-[#929894] shrink-0" />
    </button>
  );

  const renderEditableRow = ({
    field,
    icon,
    label,
    value,
    inputId,
    placeholder,
    allowEmpty = false,
    isMono = false,
  }: {
    field: EditableField;
    icon: React.ReactNode;
    label: string;
    value?: string;
    inputId: string;
    placeholder: string;
    allowEmpty?: boolean;
    isMono?: boolean;
  }) => (
    <div className="px-4 py-3.5">
      {editingField === field ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <label
              htmlFor={inputId}
              className="text-[11.5px] font-semibold text-[#1C1F1D] block mb-1"
            >
              {label}
            </label>
            <input
              id={inputId}
              type={field === 'phone' ? 'tel' : 'text'}
              autoFocus
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveField(field);
                if (e.key === 'Escape') setEditingField(null);
              }}
              className={`w-full bg-transparent border-b-[1.5px] border-[#1C1F1D] pb-1 text-[14.5px] font-semibold text-[#141715] focus:outline-none placeholder:text-[#929894] ${
                isMono ? 'font-mono tracking-wide tabular-nums' : ''
              }`}
              placeholder={placeholder}
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0 pt-4">
            <button
              type="button"
              onClick={() => setEditingField(null)}
              className="h-9 px-3 text-[12.5px] font-medium text-[#666E69] hover:text-[#141715] rounded-[8px] hover:bg-[#F2F4F3] transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => handleSaveField(field)}
              className="h-9 px-3.5 bg-[#00A652] hover:bg-[#008E46] text-white text-[12.5px] font-semibold rounded-[8px] active:scale-95 transition-all cursor-pointer"
            >
              {t('common.save')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 min-h-[44px]">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
              {icon}
            </span>
            <div className="min-w-0 flex-1">
              <span className="text-[11.5px] font-medium text-[#666E69] block">
                {label}
              </span>
              {value ? (
                <span
                  className={`text-[14px] font-semibold text-[#141715] truncate block mt-0.5 ${
                    isMono ? 'font-mono tracking-tight tabular-nums' : ''
                  }`}
                >
                  {value}
                </span>
              ) : (
                <span className="text-[13px] text-[#8E9591] block mt-0.5">
                  {t('common.notSet')}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleStartEdit(field)}
            className="h-8 px-3 text-[12.5px] font-semibold text-[#00A652] bg-[#E6F6EE] hover:bg-[#D5EFE2] rounded-[8px] active:scale-95 transition-all cursor-pointer shrink-0"
          >
            {allowEmpty && !value ? t('common.add') : t('common.edit')}
          </button>
        </div>
      )}
    </div>
  );

  const renderToggleSwitch = (checked: boolean) => (
    <span
      aria-hidden="true"
      className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
        checked ? 'bg-[#00A652]' : 'bg-[#D6DAD7]'
      }`}
    >
      <span
        className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </span>
  );

  const renderSubViewHeader = (title: string) => {
    // When parent App renders the dedicated sticky page header, skip duplicating it here
    if (onChangeSection) return null;
    return (
      <div className="flex items-center gap-2 pt-1 pb-4">
        <button
          type="button"
          onClick={goBackToMenu}
          aria-label={t('common.back')}
          className="w-9 h-9 -ml-1.5 rounded-[10px] hover:bg-[#ECEFED] active:scale-95 text-[#141715] flex items-center justify-center transition-all cursor-pointer shrink-0"
        >
          <ArrowLeft size={20} strokeWidth={2.2} />
        </button>
        <h2 className="text-[20px] font-bold text-[#141715] tracking-[-0.02em] truncate">
          {title}
        </h2>
      </div>
    );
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

      <AnimatePresence mode="wait" initial={false}>
        {activeSection === 'menu' && (
          <motion.div
            key="profile-menu"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {/* Centered Circular Profile inside Rectangular Container */}
            <div className="bg-white border border-[#E5E8E5] rounded-[14px] shadow-[0_2px_10px_rgba(32,37,34,0.02)] px-5 pt-10 pb-8 min-h-[196px] mb-4 flex flex-col items-center justify-center text-center">
              <div className="relative mb-3.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingPhoto}
                  aria-label={t('profile.changePhoto')}
                  className="w-[88px] h-[88px] rounded-full bg-[#F2F4F3] border border-[#E5E8E5] ring-4 ring-white shadow-[0_8px_24px_rgba(32,37,34,0.08)] overflow-hidden flex items-center justify-center text-[#1C1F1D] transition-transform active:scale-95 cursor-pointer relative group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1F1D]"
                >
                  {formData.avatarUrl ? (
                    <img
                      src={formData.avatarUrl}
                      alt={formData.storeName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover select-none"
                    />
                  ) : (
                    <Store size={36} strokeWidth={1.8} className="text-[#1C1F1D]" />
                  )}
                  <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Camera size={20} className="text-white" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingPhoto}
                  aria-label={t('profile.uploadPhoto')}
                  className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#00A652] hover:bg-[#008E46] text-white flex items-center justify-center shadow-sm ring-2 ring-white cursor-pointer transition-colors active:scale-95"
                >
                  {isUploadingPhoto ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Camera size={13} strokeWidth={2.2} />
                  )}
                </button>
              </div>

              <h2 className="text-[22px] font-bold text-[#141715] tracking-[-0.02em] leading-snug text-balance">
                {formData.storeName || 'My Store'}
              </h2>
              <p className="text-[13px] text-[#666E69] mt-1 font-medium">
                {formatBusinessTypeLabel(formData.businessType || 'Retail & Grocery')}
              </p>
            </div>

            {/* Single Clean Settings Container (bare icons without box containers) */}
            <div className={CARD_CLASS}>
              {renderMenuRow({
                id: 'profile-nav-store',
                icon: <Store size={20} strokeWidth={1.85} />,
                title: t('profile.storeDetails'),
                subtitle:
                  language === 'fil'
                    ? 'Pangalan ng tindahan, may-ari, telepono, TIN'
                    : 'Store name, owner, phone, address, TIN',
                onClick: () => setActiveSection('store'),
              })}

              {renderMenuRow({
                id: 'profile-nav-preferences',
                icon: <SlidersHorizontal size={20} strokeWidth={1.85} />,
                title: language === 'fil' ? 'Mga kagustuhan' : 'Preferences',
                subtitle: `${
                  language === 'fil' ? t('profile.languageFilipino') : t('profile.languageEnglish')
                } · ${isUsd ? 'USD ($)' : 'PHP (₱)'}`,
                onClick: () => setActiveSection('preferences'),
              })}

              {renderMenuRow({
                id: 'profile-nav-receipts',
                icon: <Receipt size={20} strokeWidth={1.85} />,
                title: language === 'fil' ? 'Mga resibo' : 'Receipts',
                subtitle:
                  language === 'fil'
                    ? 'TIN sa resibo at mensahe ng pasasalamat'
                    : 'Show TIN & custom thank-you message',
                onClick: () => setActiveSection('receipts'),
              })}

              {renderMenuRow({
                id: 'profile-nav-inventory',
                icon: <Package size={20} strokeWidth={1.85} />,
                title: language === 'fil' ? 'Default ng imbentaryo' : 'Inventory defaults',
                subtitle:
                  language === 'fil'
                    ? `Paalala kapag ${defaultLowStock} pababa ang stock`
                    : `Low-stock alert default: ${defaultLowStock} units`,
                onClick: () => setActiveSection('inventory'),
              })}

              {renderMenuRow({
                id: 'profile-nav-data',
                icon: <Database size={20} strokeWidth={1.85} />,
                title: t('profile.dataStorage'),
                subtitle:
                  language === 'fil'
                    ? 'Backup, restore, storage health, reset'
                    : 'Backup, restore, storage health, reset',
                onClick: () => setActiveSection('data'),
              })}

              {renderMenuRow({
                id: 'profile-nav-help',
                icon: <HelpCircle size={20} strokeWidth={1.85} />,
                title: language === 'fil' ? 'Tulong at gabay' : 'Help & guide',
                subtitle:
                  language === 'fil'
                    ? 'Mga tip sa paggamit ng app'
                    : 'Quick tips for scanning, sales & backups',
                onClick: () => setActiveSection('help'),
              })}

              {renderMenuRow({
                id: 'profile-nav-privacy',
                icon: <Shield size={20} strokeWidth={1.85} />,
                title: language === 'fil' ? 'Privacy at patakaran' : 'Privacy & policy',
                subtitle:
                  language === 'fil'
                    ? 'Paano pinapangalagaan ang iyong data'
                    : 'Offline storage policy & permissions',
                onClick: () => setActiveSection('privacy'),
              })}

              {renderMenuRow({
                id: 'profile-nav-about',
                icon: <Info size={20} strokeWidth={1.85} />,
                title: language === 'fil' ? 'Tungkol sa app' : 'About',
                subtitle:
                  language === 'fil'
                    ? 'Offline na POS para sa tindahan'
                    : 'Offline-first point of sale details',
                onClick: () => setActiveSection('about'),
              })}
            </div>
          </motion.div>
        )}

        {activeSection === 'store' && (
          <motion.div
            key="profile-store"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(t('profile.storeDetails'))}

            <div className={CARD_CLASS}>
              {renderEditableRow({
                field: 'storeName',
                icon: <Store size={19} strokeWidth={1.85} />,
                label: t('profile.storeName'),
                value: formData.storeName || 'My Store',
                inputId: 'profile-store-name-input',
                placeholder: t('profile.storeNamePlaceholder'),
              })}

              {renderEditableRow({
                field: 'ownerName',
                icon: <User size={19} strokeWidth={1.85} />,
                label: t('profile.ownerName'),
                value: formData.ownerName || 'Store Owner',
                inputId: 'profile-owner-name-input',
                placeholder: t('profile.ownerNamePlaceholder'),
              })}

              {/* Business Type */}
              <div className="px-4 py-3.5">
                {editingField === 'businessType' ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <label
                        htmlFor="profile-business-type-select"
                        className="text-[11.5px] font-semibold text-[#1C1F1D] block mb-1"
                      >
                        {t('profile.businessType')}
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
                          toast.success(t('profile.saved'));
                        }}
                        className="w-full bg-transparent border-b-[1.5px] border-[#1C1F1D] pb-1 text-[14.5px] font-semibold text-[#141715] focus:outline-none cursor-pointer"
                      >
                        {BUSINESS_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {formatBusinessTypeLabel(type)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="shrink-0 pt-4">
                      <button
                        type="button"
                        onClick={() => setEditingField(null)}
                        className="h-9 px-3 text-[12.5px] font-semibold text-[#00A652] bg-[#E6F6EE] hover:bg-[#D5EFE2] rounded-[8px] transition-colors cursor-pointer"
                      >
                        {t('common.done')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 min-h-[44px]">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                        <Briefcase size={19} strokeWidth={1.85} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="text-[11.5px] font-medium text-[#666E69] block">
                          {t('profile.businessType')}
                        </span>
                        <span className="text-[14px] font-semibold text-[#141715] truncate block mt-0.5">
                          {formatBusinessTypeLabel(formData.businessType || 'Retail & Grocery')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartEdit('businessType')}
                      className="h-8 px-3 text-[12.5px] font-semibold text-[#00A652] bg-[#E6F6EE] hover:bg-[#D5EFE2] rounded-[8px] active:scale-95 transition-all cursor-pointer shrink-0"
                    >
                      {t('common.edit')}
                    </button>
                  </div>
                )}
              </div>

              {renderEditableRow({
                field: 'phone',
                icon: <Phone size={19} strokeWidth={1.85} />,
                label: t('profile.phone'),
                value: formData.phone,
                inputId: 'profile-phone-input',
                placeholder: t('profile.phonePlaceholder'),
                allowEmpty: true,
              })}

              {renderEditableRow({
                field: 'address',
                icon: <MapPin size={19} strokeWidth={1.85} />,
                label: t('profile.address'),
                value: formData.address,
                inputId: 'profile-address-input',
                placeholder: t('profile.addressPlaceholder'),
                allowEmpty: true,
              })}

              {/* TIN Number */}
              <div className="px-4 py-3.5">
                {editingField === 'tinNumber' ? (
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <label
                          htmlFor="profile-tin-input"
                          className="text-[11.5px] font-semibold text-[#1C1F1D] truncate"
                        >
                          {t('profile.tin')}
                        </label>
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            tempValue.replace(/\D/g, '').length >= 12
                              ? 'text-[#141715] font-semibold'
                              : 'text-[#666E69]'
                          }`}
                        >
                          {tempValue.replace(/\D/g, '').length}/12
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingField(null)}
                          className="h-9 px-3 text-[12.5px] font-medium text-[#666E69] hover:text-[#141715] rounded-[8px] hover:bg-[#F2F4F3] transition-colors cursor-pointer"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveField('tinNumber')}
                          className="h-9 px-3.5 bg-[#00A652] hover:bg-[#008E46] text-white text-[12.5px] font-semibold rounded-[8px] active:scale-95 transition-all cursor-pointer"
                        >
                          {t('common.save')}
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
                      className="w-full bg-transparent border-b-[1.5px] border-[#1C1F1D] pb-1 pt-0.5 text-[14.5px] font-semibold font-mono tracking-wide text-[#141715] tabular-nums focus:outline-none placeholder:text-[#929894]"
                      placeholder="000-000-000-000"
                    />

                    <div className="flex items-center justify-between text-[11.5px] text-[#666E69] mt-1.5">
                      <span>
                        {language === 'fil'
                          ? '9 hanggang 12 na numero (hal. 123-456-789-000)'
                          : '9 to 12 digits (e.g. 123-456-789-000)'}
                      </span>
                      {tempValue.trim() && (
                        <button
                          type="button"
                          onClick={() => setTempValue('')}
                          className="font-semibold text-[#4B524D] hover:text-[#141715] hover:underline transition-colors cursor-pointer"
                        >
                          {t('common.clear')}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 min-h-[44px]">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                        <FileText size={19} strokeWidth={1.85} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="text-[11.5px] font-medium text-[#666E69] block">
                          Tax Identification Number (TIN)
                        </span>
                        {formData.tinNumber ? (
                          <span className="text-[14px] font-semibold text-[#141715] font-mono tracking-tight tabular-nums truncate block mt-0.5">
                            {formData.tinNumber}
                          </span>
                        ) : (
                          <span className="text-[13px] text-[#8E9591] block mt-0.5">
                            {t('common.notSet')}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartEdit('tinNumber')}
                      className="h-8 px-3 text-[12.5px] font-semibold text-[#00A652] bg-[#E6F6EE] hover:bg-[#D5EFE2] rounded-[8px] active:scale-95 transition-all cursor-pointer shrink-0"
                    >
                      {formData.tinNumber ? t('common.edit') : t('common.add')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {activeSection === 'preferences' && (
          <motion.div
            key="profile-preferences"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(language === 'fil' ? 'Mga kagustuhan' : 'Preferences')}

            <div className={CARD_CLASS}>
              {/* Language */}
              <div className="px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                      <Globe size={19} strokeWidth={1.85} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                        {t('profile.language')}
                      </p>
                      <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                        {language === 'fil' ? t('profile.languageSubFil') : t('profile.languageSubEn')}
                      </p>
                    </div>
                  </div>

                  <div
                    id="profile-language-switch"
                    role="group"
                    aria-label={t('profile.language')}
                    className="inline-flex items-center bg-[#F2F4F3] border border-[#E5E8E5] rounded-[10px] p-1 shrink-0"
                  >
                    <button
                      id="profile-lang-en"
                      type="button"
                      onClick={() => setLanguage('en')}
                      aria-pressed={language === 'en'}
                      className={`h-8 px-2.5 rounded-[7px] text-[12px] font-semibold transition-all cursor-pointer ${
                        language === 'en'
                          ? 'bg-[#00A652] text-white shadow-xs'
                          : 'text-[#666E69] hover:text-[#141715]'
                      }`}
                    >
                      {t('profile.languageEnglish')}
                    </button>
                    <button
                      id="profile-lang-fil"
                      type="button"
                      onClick={() => setLanguage('fil')}
                      aria-pressed={language === 'fil'}
                      className={`h-8 px-2.5 rounded-[7px] text-[12px] font-semibold transition-all cursor-pointer ${
                        language === 'fil'
                          ? 'bg-[#00A652] text-white shadow-xs'
                          : 'text-[#666E69] hover:text-[#141715]'
                      }`}
                    >
                      {t('profile.languageFilipino')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Currency */}
              <div className="px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                      <Banknote size={19} strokeWidth={1.85} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                        {language === 'fil' ? 'Salapi' : 'Currency'}
                      </p>
                      <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                        {language === 'fil' ? 'Simbolo sa presyo at resibo' : 'Shown on prices & receipts'}
                      </p>
                    </div>
                  </div>

                  <div
                    role="group"
                    aria-label={language === 'fil' ? 'Salapi' : 'Currency'}
                    className="inline-flex items-center bg-[#F2F4F3] border border-[#E5E8E5] rounded-[10px] p-1 shrink-0"
                  >
                    <button
                      id="profile-currency-php"
                      type="button"
                      onClick={() => handleSetCurrency('PHP (₱)')}
                      aria-pressed={!isUsd}
                      className={`h-8 px-2.5 rounded-[7px] text-[12px] font-semibold transition-all cursor-pointer ${
                        !isUsd
                          ? 'bg-[#00A652] text-white shadow-xs'
                          : 'text-[#666E69] hover:text-[#141715]'
                      }`}
                    >
                      PHP (₱)
                    </button>
                    <button
                      id="profile-currency-usd"
                      type="button"
                      onClick={() => handleSetCurrency('USD ($)')}
                      aria-pressed={isUsd}
                      className={`h-8 px-2.5 rounded-[7px] text-[12px] font-semibold transition-all cursor-pointer ${
                        isUsd
                          ? 'bg-[#00A652] text-white shadow-xs'
                          : 'text-[#666E69] hover:text-[#141715]'
                      }`}
                    >
                      USD ($)
                    </button>
                  </div>
                </div>
              </div>

              {/* Hide sales amount by default */}
              <button
                id="profile-hide-sales-toggle"
                type="button"
                role="switch"
                aria-checked={hideSalesDefault}
                onClick={handleToggleHideSalesDefault}
                className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                    <EyeOff size={19} strokeWidth={1.85} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                      {language === 'fil' ? 'Itago ang halaga ng benta' : 'Hide sales by default'}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                      {language === 'fil'
                        ? 'Itago ang total sa Home pagbukas ng app'
                        : 'Mask the Home total when opening'}
                    </p>
                  </div>
                </div>

                {renderToggleSwitch(hideSalesDefault)}
              </button>
            </div>
          </motion.div>
        )}

        {activeSection === 'receipts' && (
          <motion.div
            key="profile-receipts"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(language === 'fil' ? 'Mga resibo' : 'Receipts')}

            <div className={CARD_CLASS}>
              {/* Show TIN on receipts */}
              <button
                id="profile-show-tin-toggle"
                type="button"
                role="switch"
                aria-checked={showTinOnReceipt}
                onClick={handleToggleShowTinOnReceipt}
                className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                    <FileText size={19} strokeWidth={1.85} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                      {language === 'fil' ? 'Ipakita ang TIN sa resibo' : 'Show TIN on receipts'}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                      {language === 'fil'
                        ? 'Kapag nakalagay ang TIN ng tindahan'
                        : 'Display store TIN below the store name'}
                    </p>
                  </div>
                </div>

                {renderToggleSwitch(showTinOnReceipt)}
              </button>

              {/* Custom thank-you message */}
              <div className="px-4 py-4">
                {isEditingReceiptMsg ? (
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="profile-receipt-message-input"
                        className="text-[11.5px] font-semibold text-[#1C1F1D] block mb-1"
                      >
                        {language === 'fil' ? 'Mensahe sa resibo' : 'Thank-you message'}
                      </label>
                      <input
                        id="profile-receipt-message-input"
                        type="text"
                        autoFocus
                        maxLength={120}
                        value={tempReceiptMsg}
                        onChange={(e) => setTempReceiptMsg(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveReceiptMessage();
                          if (e.key === 'Escape') setIsEditingReceiptMsg(false);
                        }}
                        placeholder={t('receipt.successMessage')}
                        className="w-full bg-transparent border-b-[1.5px] border-[#1C1F1D] pb-1 text-[14.5px] font-semibold text-[#141715] focus:outline-none placeholder:text-[#929894]"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-1.5">
                      {receiptMessage && (
                        <button
                          type="button"
                          onClick={() => setTempReceiptMsg('')}
                          className="h-9 px-3 mr-auto text-[12.5px] font-medium text-[#4B524D] hover:text-[#141715] rounded-[8px] hover:bg-[#F2F4F3] transition-colors cursor-pointer"
                        >
                          {t('common.reset')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsEditingReceiptMsg(false)}
                        className="h-9 px-3 text-[12.5px] font-medium text-[#666E69] hover:text-[#141715] rounded-[8px] hover:bg-[#F2F4F3] transition-colors cursor-pointer"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveReceiptMessage}
                        className="h-9 px-3.5 bg-[#00A652] hover:bg-[#008E46] text-white text-[12.5px] font-semibold rounded-[8px] active:scale-95 transition-all cursor-pointer"
                      >
                        {t('common.save')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                        <MessageSquare size={19} strokeWidth={1.85} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="text-[11.5px] font-medium text-[#666E69] block">
                          {language === 'fil' ? 'Mensahe sa resibo' : 'Thank-you message'}
                        </span>
                        <span className="text-[14px] font-semibold text-[#141715] truncate block mt-0.5">
                          {receiptMessage || t('receipt.successMessage')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setTempReceiptMsg(receiptMessage);
                        setIsEditingReceiptMsg(true);
                      }}
                      className="h-8 px-3 text-[12.5px] font-semibold text-[#00A652] bg-[#E6F6EE] hover:bg-[#D5EFE2] rounded-[8px] active:scale-95 transition-all cursor-pointer shrink-0"
                    >
                      {t('common.edit')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {activeSection === 'inventory' && (
          <motion.div
            key="profile-inventory"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(language === 'fil' ? 'Default ng imbentaryo' : 'Inventory defaults')}

            <div className={CARD_CLASS}>
              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                    <Package size={19} strokeWidth={1.85} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141715] leading-snug">
                      {language === 'fil' ? 'Low-stock threshold' : 'Low-stock threshold'}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5">
                      {language === 'fil'
                        ? 'Ginagamit kapag nagdadagdag ng bagong produkto'
                        : 'Used as default when adding new products'}
                    </p>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 bg-[#F2F4F3] border border-[#E5E8E5] rounded-[10px] p-1 shrink-0">
                  <button
                    id="profile-lowstock-minus"
                    type="button"
                    onClick={() => handleUpdateLowStock(defaultLowStock - 1)}
                    aria-label={language === 'fil' ? 'Bawasan' : 'Decrease'}
                    className="w-8 h-8 rounded-[7px] bg-white hover:bg-[#E7E9E8] text-[#141715] flex items-center justify-center cursor-pointer transition-colors active:scale-95"
                  >
                    <Minus size={14} strokeWidth={2.3} />
                  </button>
                  <span className="min-w-[28px] text-center text-[14px] font-bold text-[#141715] tabular-nums">
                    {defaultLowStock}
                  </span>
                  <button
                    id="profile-lowstock-plus"
                    type="button"
                    onClick={() => handleUpdateLowStock(defaultLowStock + 1)}
                    aria-label={language === 'fil' ? 'Dagdagan' : 'Increase'}
                    className="w-8 h-8 rounded-[7px] bg-[#00A652] hover:bg-[#008E46] text-white flex items-center justify-center cursor-pointer transition-colors active:scale-95"
                  >
                    <Plus size={14} strokeWidth={2.3} />
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {activeSection === 'data' && (
          <motion.div
            key="profile-data"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(t('profile.dataStorage'))}

            <div className={CARD_CLASS}>
              {/* Export Backup */}
              <button
                type="button"
                onClick={handleExportBackup}
                disabled={isExporting}
                className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer disabled:opacity-60 text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                    {isExporting ? (
                      <Loader2 size={19} className="animate-spin" />
                    ) : (
                      <Download size={19} strokeWidth={1.85} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                      {t('profile.exportBackup')}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                      {t('profile.exportBackupDesc')}
                    </p>
                  </div>
                </div>
                <ChevronRight size={17} className="text-[#929894] shrink-0" />
              </button>

              {/* Restore Backup */}
              <button
                type="button"
                onClick={() => restoreFileInputRef.current?.click()}
                disabled={isRestoring}
                className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer disabled:opacity-60 text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                    {isRestoring ? (
                      <Loader2 size={19} className="animate-spin" />
                    ) : (
                      <Upload size={19} strokeWidth={1.85} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                      {t('profile.restoreBackup')}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                      {t('profile.restoreBackupDesc')}
                    </p>
                  </div>
                </div>
                <ChevronRight size={17} className="text-[#929894] shrink-0" />
              </button>

              {/* Storage Health */}
              <button
                type="button"
                onClick={() => setShowHealthModal(true)}
                className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                    <ShieldCheck size={19} strokeWidth={1.85} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                      {t('profile.storageHealth')}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                      {t('profile.storageHealthDesc')}
                    </p>
                  </div>
                </div>
                <ChevronRight size={17} className="text-[#929894] shrink-0" />
              </button>

              {/* Reset All Data (kept neatly inside Data & Backup) */}
              {onResetAllData && (
                <button
                  id="clear-all-data-button"
                  type="button"
                  onClick={() => setShowResetBackupReminder(true)}
                  className="w-full px-4 py-3.5 min-h-[60px] flex items-center justify-between gap-3 hover:bg-[#F6F7F6] active:bg-[#ECEEEC] transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="text-[#1C1F1D] shrink-0 flex items-center justify-center">
                      <Trash2 size={19} strokeWidth={1.85} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-[#141715] leading-snug truncate">
                        {t('profile.resetAllData')}
                      </p>
                      <p className="text-[12px] text-[#666E69] mt-0.5 truncate">
                        {t('profile.resetAllDataDesc')}
                      </p>
                    </div>
                  </div>
                  <ChevronRight size={17} className="text-[#929894] shrink-0" />
                </button>
              )}
            </div>

            {/* Pending Restore Preview */}
            {pendingRestore && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="mt-3 p-4 bg-white border border-[#E5E8E5] rounded-[14px] shadow-[0_2px_10px_rgba(32,37,34,0.02)] space-y-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle size={16} className="text-[#4B524D] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-[#141715] truncate">
                      {pendingRestore.storeName}
                    </p>
                    <p className="text-[12px] text-[#666E69] mt-0.5 tabular-nums">
                      {t('profile.pendingRestoreSummary', {
                        items: pendingRestore.productCount,
                        sales: pendingRestore.salesCount,
                        loans: pendingRestore.loanCount || 0,
                        expenses: pendingRestore.expenseCount || 0,
                        notes: pendingRestore.noteCount || 0,
                      })}
                    </p>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingRestore(null)}
                    disabled={isRestoring}
                    className="flex-1 h-10 rounded-[10px] border border-[#E5E8E5] text-[13px] font-medium text-[#141715] hover:bg-[#F2F4F3] transition-colors cursor-pointer"
                  >
                    {t('profile.cancelRestore')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRestoreBackupReminder(true)}
                    disabled={isRestoring}
                    className="flex-1 h-10 rounded-[10px] bg-[#00A652] hover:bg-[#008E46] text-white text-[13px] font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    {isRestoring ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>{language === 'fil' ? 'Nire-restore...' : 'Restoring...'}</span>
                      </>
                    ) : (
                      <span>{t('profile.applyRestore')}</span>
                    )}
                  </button>
                </div>
              </motion.div>
            )}
          </motion.div>
        )}

        {activeSection === 'help' && (
          <motion.div
            key="profile-help"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(language === 'fil' ? 'Tulong at gabay' : 'Help & guide')}

            <div className={CARD_CLASS}>
              <div className="px-4 py-4 flex items-start gap-3.5">
                <ScanLine size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Mabilis na pag-checkout' : 'Fast barcode checkout'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Pindutin ang scan button sa gitna para mag-scan ng barcode o lumipat sa Lahat ng produkto para pumili nang manu-mano.'
                      : 'Tap the center scan button to scan item barcodes, or switch to All products to pick items manually.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-4 flex items-start gap-3.5">
                <Package size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Mga kahon sa imbentaryo' : 'Organize with boxes'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Igrupo ang iyong mga paninda sa mga kahon (tulad ng Inumin o Snacks) para mas madaling mahanap at mabilang ang stock.'
                      : 'Group products into boxes (like Drinks or Snacks) to browse stock faster and manage categories easily.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-4 flex items-start gap-3.5">
                <Receipt size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Pag-void at PDF report' : 'Void sales & PDF reports'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Buksan ang anumang transaksyon para i-download ang resibo o i-void kung may mali. Sa Stats makikita ang PDF export.'
                      : 'Open any transaction to download its receipt or void a mistake. Export period summaries as PDF from Stats.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-4 flex items-start gap-3.5">
                <Download size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Regular na backup' : 'Back up regularly'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Dahil naka-save lokal ang lahat, ugaliing mag-export ng backup sa Data at imbakan para ligtas ang records.'
                      : 'Because everything is stored locally, export a backup file under Data & storage before clearing browser data or changing phones.'}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {activeSection === 'privacy' && (
          <motion.div
            key="profile-privacy"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(language === 'fil' ? 'Privacy at patakaran' : 'Privacy & policy')}

            <div className={CARD_CLASS}>
              <div className="px-4 py-4 flex items-start gap-3.5">
                <HardDrive size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Lokal na imbakan lang' : 'Stored locally on your device'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Lahat ng iyong produkto, benta, utang, gastusin, layunin, at tala ay naka-save mismo sa device na ito. Walang ina-upload sa cloud server.'
                      : 'All products, sales, loans, expenses, goals, notes, and store details are saved directly on this device. Nothing is uploaded to external servers.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-4 flex items-start gap-3.5">
                <ShieldCheck size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Walang tracking o ads' : 'No tracking or data sharing'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Hindi nangongolekta ang app ng personal na analytics, hindi nagpapakita ng ads, at hindi nagbabahagi ng iyong data sa ibang partido.'
                      : 'This app does not collect usage analytics, show third-party ads, or share your store records with anyone.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-4 flex items-start gap-3.5">
                <Camera size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Kamera at mga file' : 'Camera & file access'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Ginagamit lang ang kamera kapag nag-i-scan ka ng barcode, at ang mga file kapag pumipili ka ng larawan o nagba-backup.'
                      : 'Camera access is used only while scanning barcodes, and file access is used only when picking photos or exporting/restoring backups.'}
                  </p>
                </div>
              </div>

              <div className="px-4 py-4 flex items-start gap-3.5">
                <Trash2 size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[#141715]">
                    {language === 'fil' ? 'Ikaw ang may kontrol' : 'Full control of your data'}
                  </p>
                  <p className="text-[12.5px] text-[#666E69] mt-1 leading-relaxed">
                    {language === 'fil'
                      ? 'Puwede kang mag-download ng backup o burahin nang permanente ang lahat ng record anumang oras sa Data at imbakan.'
                      : 'You can export a backup file or permanently erase every record anytime under Data & storage.'}
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {activeSection === 'about' && (
          <motion.div
            key="profile-about"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            {renderSubViewHeader(language === 'fil' ? 'Tungkol sa app' : 'About')}

            <div className={CARD_CLASS}>
              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Store size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0" />
                  <span className="text-[14px] font-medium text-[#666E69]">
                    {t('profile.storeName')}
                  </span>
                </div>
                <span className="text-[14px] font-semibold text-[#141715] truncate">
                  {formData.storeName || 'My Store'}
                </span>
              </div>

              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <HardDrive size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0" />
                  <span className="text-[14px] font-medium text-[#666E69]">
                    {language === 'fil' ? 'Paraan ng pag-save' : 'Storage mode'}
                  </span>
                </div>
                <span className="text-[14px] font-semibold text-[#141715]">
                  {language === 'fil' ? 'Offline (Device)' : 'Offline (Local)'}
                </span>
              </div>

              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Globe size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0" />
                  <span className="text-[14px] font-medium text-[#666E69]">
                    {t('profile.language')}
                  </span>
                </div>
                <span className="text-[14px] font-semibold text-[#141715]">
                  {language === 'fil' ? t('profile.languageFilipino') : t('profile.languageEnglish')}
                </span>
              </div>

              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <Banknote size={19} strokeWidth={1.85} className="text-[#1C1F1D] shrink-0" />
                  <span className="text-[14px] font-medium text-[#666E69]">
                    {language === 'fil' ? 'Salapi' : 'Currency'}
                  </span>
                </div>
                <span className="text-[14px] font-semibold text-[#141715]">
                  {isUsd ? 'USD ($)' : 'PHP (₱)'}
                </span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Storage Health Check Modal */}
      <StorageHealthModal
        isOpen={showHealthModal}
        onClose={() => setShowHealthModal(false)}
      />

      {/* Backup Reminder for Factory Reset */}
      <BackupReminderModal
        isOpen={showResetBackupReminder}
        title={t('profile.resetConfirmTitle')}
        description={t('profile.resetConfirmBody')}
        destructiveActionLabel={t('profile.resetConfirmButton')}
        onProceed={() => {
          setShowResetBackupReminder(false);
          if (onResetAllData) {
            onResetAllData();
            toast.success(t('profile.resetSuccess'));
          }
        }}
        onCancel={() => setShowResetBackupReminder(false)}
      />

      {/* Backup Reminder for Restore Overwrite */}
      <BackupReminderModal
        isOpen={showRestoreBackupReminder}
        title={t('profile.pendingRestoreTitle')}
        description={
          language === 'fil'
            ? 'Papalitan ng backup file na ito ang kasalukuyang data ng iyong tindahan.'
            : 'Restoring will replace current records with the selected backup file.'
        }
        destructiveActionLabel={t('profile.applyRestore')}
        onProceed={() => {
          setShowRestoreBackupReminder(false);
          handleConfirmRestore();
        }}
        onCancel={() => setShowRestoreBackupReminder(false)}
      />
    </motion.div>
  );
};
