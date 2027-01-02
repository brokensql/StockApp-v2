import React from 'react';
import { SaleTransaction } from '../types';
import { getPHTParts } from '../utils/philippineDate';
import { ConfettiExplosion } from './ui/ticket-confirmation-card';
import { getStoredStoreName, getStoredTIN } from '../utils/storeProfile';
import { parseStrictCashAmount } from '../utils/currency';
import { useLanguage } from '../i18n/LanguageContext';
import { RECEIPT_MESSAGE_KEY, SHOW_TIN_ON_RECEIPT_KEY } from '../utils/storageKeys';

interface ReceiptTicketCardProps {
  transaction: SaleTransaction;
  cashTendered?: number | string;
  changeAmount?: number;
  hideThankYou?: boolean;
  maxItems?: number;
  enableConfetti?: boolean;
  hideBrokenLine?: boolean;
  isPeekingShadow?: boolean;
  storeName?: string;
  tinNumber?: string;
  showAllProducts?: boolean;
  currencySymbol?: string;
  flatTop?: boolean;
}

export const ReceiptTicketCard: React.FC<ReceiptTicketCardProps> = ({
  transaction,
  cashTendered,
  changeAmount,
  hideThankYou = false,
  maxItems,
  enableConfetti = true,
  hideBrokenLine = false,
  isPeekingShadow = false,
  storeName,
  tinNumber,
  showAllProducts = false,
  currencySymbol = '₱',
  flatTop = false,
}) => {
  const { t } = useLanguage();
  const [showConfetti, setShowConfetti] = React.useState(false);

  // Cool neutral gray card background (matching Quick actions) for peeking receipts, white for active front receipt
  const cardBgClass = isPeekingShadow ? 'bg-[#EEF2F5]' : 'bg-white';
  const cardSvgFill = isPeekingShadow ? '#EEF2F5' : '#FFFFFF';

  const displayStoreName =
    storeName?.trim() ||
    transaction.storeName?.trim() ||
    getStoredStoreName();

  const displayTIN = (
    tinNumber?.trim() ||
    transaction.tinNumber?.trim() ||
    getStoredTIN()
  )?.trim();

  React.useEffect(() => {
    if (!hideThankYou && enableConfetti) {
      const mountTimer = setTimeout(() => setShowConfetti(true), 100);
      const unmountTimer = setTimeout(() => setShowConfetti(false), 6000);
      return () => {
        clearTimeout(mountTimer);
        clearTimeout(unmountTimer);
      };
    }
  }, [hideThankYou, enableConfetti]);

  // Format currency using selected store currency symbol
  const formatCurrency = (val?: number | null) => {
    const num = typeof val === 'number' && !isNaN(val) ? val : 0;
    return `${currencySymbol}${num.toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  // Format date & time matching reference design (e.g., "22 Aug, 2025 | 13:29") in Philippine Time
  const formatReceiptDateTime = (timestamp?: number | string) => {
    const d = timestamp ? new Date(timestamp) : new Date();
    const valid = isNaN(d.getTime()) ? new Date() : d;
    const parts = getPHTParts(valid);
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    const monthStr = months[parts.month - 1];
    const dayStr = String(parts.day).padStart(2, '0');
    const hourStr = String(parts.hour).padStart(2, '0');
    const minStr = String(parts.minute).padStart(2, '0');
    return `${dayStr} ${monthStr}, ${parts.year} | ${hourStr}:${minStr}`;
  };

  // Realistic numeric barcode derived from transaction
  const barcodeNumber = React.useMemo(() => {
    const numPart = transaction.transactionNumber.replace(/\D/g, '').padEnd(6, '0');
    const epochPart = String(transaction.createdAt || Date.now()).slice(-9);
    return `400600${numPart.slice(0, 6)}${epochPart}`;
  }, [transaction]);

  const parsedCash =
    typeof cashTendered === 'string'
      ? (parseStrictCashAmount(cashTendered) ?? 0)
      : typeof cashTendered === 'number' && Number.isFinite(cashTendered) && cashTendered >= 0
      ? cashTendered
      : 0;
  const actualChange = changeAmount !== undefined ? changeAmount : Math.max(0, parsedCash - transaction.total);

  return (
    <>
      {showConfetti && <ConfettiExplosion />}
      <div
        className={
          hideThankYou
            ? 'w-full relative overflow-visible [clip-path:polygon(-100%_0px,200%_0px,200%_9999px,-100%_9999px)]'
            : 'w-full relative'
        }
      >
        <div
          id="receipt-ticket-card"
          className={`w-full relative flex flex-col ${
            hideThankYou
              ? 'drop-shadow-[0_12px_14px_rgba(37,40,37,0.09)]'
              : 'drop-shadow-[0_12px_28px_rgba(0,0,0,0.07)]'
          }`}
        >
        {/* Top Section: If hideThankYou is true, cut directly on the horizontal broken line so the semi-circle notches become quarter-circles */}
        {hideThankYou ? (
          <div className="flex items-stretch h-[18px] w-full select-none relative z-10 -mb-[1px]">
            {/* Left Quarter-Circle Notch: Exactly the lower quarter of the semi-circle cutout */}
            <svg
              width="16"
              height="18"
              viewBox="0 0 16 18"
              className="flex-shrink-0"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M 16,0 A 16 16 0 0 1 0,16 L 0,18 L 16,18 Z"
                fill={cardSvgFill}
              />
            </svg>

            {/* Middle Top Cut Line: much softer gray line on peeking shadows, transforms into broken/dashed line once in front */}
            <div
              className={`flex-1 ${cardBgClass} border-t ${
                hideBrokenLine
                  ? 'border-solid border-[#E2E7EC]'
                  : 'border-dashed border-[#DCE1DC] border-t-2'
              }`}
            />

            {/* Right Quarter-Circle Notch: Exactly the lower quarter of the semi-circle cutout */}
            <svg
              width="16"
              height="18"
              viewBox="0 0 16 18"
              className="flex-shrink-0"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M 0,0 A 16 16 0 0 0 16,16 L 16,18 L 0,18 Z"
                fill={cardSvgFill}
              />
            </svg>
          </div>
        ) : (
          <>
            {/* Top Header Section */}
            <div
              className={`${cardBgClass} ${
                flatTop
                  ? 'rounded-t-none pt-5 px-5 sm:px-6 pb-2'
                  : 'rounded-t-[28px] pt-4 sm:pt-5 px-6 pb-2'
              } text-center flex flex-col items-center`}
            >
              {/* App's Icon Picture (enlarged, tight snug gap to store name) */}
              <img
                src="/icon_192.png"
                alt="App icon"
                className={`${
                  flatTop
                    ? 'w-32 h-32 sm:w-36 sm:h-36'
                    : 'w-36 h-36 sm:w-40 sm:h-40'
                } mx-auto object-contain select-none block`}
                referrerPolicy="no-referrer"
              />

              {/* Store Name in place of Thank you (preserves original case, reduced gap directly under logo) */}
              <h1
                className={`${
                  flatTop ? 'text-[21px] sm:text-[23px]' : 'text-[22px] sm:text-[25px]'
                } font-extrabold text-[#202522] tracking-tight leading-tight line-clamp-2 select-none -mt-1 sm:-mt-1.5`}
              >
                {displayStoreName}
              </h1>
              {displayTIN && (() => {
                try {
                  return localStorage.getItem(SHOW_TIN_ON_RECEIPT_KEY) !== 'false';
                } catch {
                  return true;
                }
              })() && (
                <p className="text-[12px] font-semibold text-[#68716C] mt-1 select-none">
                  TIN: <span className="font-mono text-[#202522] font-bold">{displayTIN}</span>
                </p>
              )}
              <p className="text-[13px] text-[#68716C] mt-1 max-w-[260px] mx-auto leading-relaxed">
                {transaction.status === 'voided'
                  ? t('receipt.voidedMessage')
                  : (() => {
                      try {
                        const custom = localStorage.getItem(RECEIPT_MESSAGE_KEY)?.trim();
                        return custom || t('receipt.successMessage');
                      } catch {
                        return t('receipt.successMessage');
                      }
                    })()}
              </p>
              {transaction.status === 'voided' && (
                <div className="mt-2 inline-flex flex-col items-center">
                  <span className="px-2.5 py-0.5 rounded-md bg-[#FDF0EF] border border-[#F5C6C3] text-[#D94841] text-[11px] font-bold tracking-wider uppercase">
                    {t('common.voided')}
                  </span>
                  {transaction.voidReason && (
                    <span className="text-[11px] text-[#D94841] mt-1 max-w-[240px] leading-tight">
                      {t('common.reason')} {transaction.voidReason}
                    </span>
                  )}
                </div>
              )}
            </div>

          {/* Perforated Divider with TRUE TRANSPARENT HOLES */}
          <div className="flex items-stretch h-8 select-none relative z-10">
            {/* Left Notch: 100% transparent cutout hole, seamlessly revealing the background */}
            <svg
              width="16"
              height="32"
              viewBox="0 0 16 32"
              className="flex-shrink-0"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Card shape with concave semicircle arc carved out */}
              <path
                d="M 0,0 A 16 16 0 0 1 0,32 L 16,32 L 16,0 Z"
                fill={cardSvgFill}
              />
            </svg>

            {/* Middle Dashed Divider */}
            <div className={`flex-1 ${cardBgClass} flex items-center justify-center`}>
              <div className="w-full border-b-2 border-dashed border-[#DCE1DC]" />
            </div>

            {/* Right Notch: 100% transparent cutout hole, seamlessly revealing the background */}
            <svg
              width="16"
              height="32"
              viewBox="0 0 16 32"
              className="flex-shrink-0"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Card shape with concave semicircle arc carved out */}
              <path
                d="M 16,0 A 16 16 0 0 0 16,32 L 0,32 L 0,0 Z"
                fill={cardSvgFill}
              />
            </svg>
          </div>
        </>
      )}

      {/* Bottom Section */}
      <div
        className={`${cardBgClass} px-5 sm:px-6 ${
          hideThankYou
            ? 'flex-1 flex flex-col justify-between pt-3 pb-2.5 space-y-2'
            : 'pt-4 pb-4 space-y-4'
        }`}
      >
        {/* Date & Time Row */}
        <div
          className={`flex items-center justify-between gap-2.5 ${
            hideThankYou ? 'pb-1.5' : 'pb-2.5'
          } border-b border-[#F1F3F0]`}
        >
          <span className="text-[11px] font-medium text-[#68716C] whitespace-nowrap">
            {t('receipt.dateTime')}
          </span>
          <span className="text-[12px] font-bold text-[#202522] tabular-nums whitespace-nowrap">
            {formatReceiptDateTime(transaction.createdAt || transaction.timestamp)}
          </span>
        </div>

        {/* Receipt ID & Amount Row */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="block text-[11px] font-medium text-[#68716C]">
              {t('receipt.receiptId')}
            </span>
            <span className="text-[14px] font-bold text-[#202522] font-mono tracking-tight">
              {transaction.transactionNumber}
            </span>
            {displayTIN && (
              <span className="block text-[11px] font-medium text-[#68716C] mt-0.5">
                TIN: <span className="font-mono text-[#202522] font-semibold">{displayTIN}</span>
              </span>
            )}
          </div>
          <div className="text-right">
            <span className="block text-[11px] font-medium text-[#68716C]">
              {t('receipt.amount')}
            </span>
            <div className="flex items-center justify-end gap-1.5">
              {transaction.status === 'voided' && (
                <span className="px-1.5 py-0.5 rounded bg-[#FDF0EF] border border-[#F5C6C3] text-[#D94841] text-[9.5px] font-bold tracking-wide uppercase">
                  {t('common.voided')}
                </span>
              )}
              <span
                className={`text-[15.5px] font-bold tabular-nums ${
                  transaction.status === 'voided'
                    ? 'text-[#929A95] line-through'
                    : 'text-[#202522]'
                }`}
              >
                {formatCurrency(transaction.total)}
              </span>
            </div>
          </div>
        </div>

        {/* Bought Products List */}
        <div className={hideThankYou ? 'pt-0.5' : 'pt-2'}>
          <div className="flex items-center justify-between pb-1.5 border-b border-[#F1F3F0]">
            <span className="text-[11px] font-medium text-[#68716C]">
              {t('receipt.boughtProducts')} ({transaction.itemCount} {transaction.itemCount === 1 ? t('common.item') : t('common.items')})
            </span>
            <span className="text-[11px] font-medium text-[#68716C]">
              {t('receipt.total')}
            </span>
          </div>

          {(() => {
            const isUncapped = showAllProducts || (!hideThankYou && maxItems === undefined);
            const itemsToRender =
              maxItems && !isUncapped && transaction.items.length > maxItems
                ? transaction.items.slice(0, maxItems)
                : transaction.items;

            return (
              <div
                className={`divide-y divide-[#F1F3F0] ${
                  isUncapped
                    ? 'my-1'
                    : hideThankYou
                    ? 'max-h-40 my-0.5 overflow-y-auto pr-1'
                    : 'max-h-52 my-1 overflow-y-auto pr-1'
                }`}
              >
                {itemsToRender.map((item, idx) => (
                  <div key={idx} className={`${hideThankYou ? 'py-1.5' : 'py-2.5'} flex items-center justify-between text-[13px]`}>
                    <div className="min-w-0 pr-3 flex-1">
                      <p className="font-semibold text-[#202522] truncate leading-snug">{item.name}</p>
                      <p className="text-[11.5px] text-[#68716C] mt-0.5 tabular-nums">
                        {item.quantity} × {formatCurrency(item.unitPrice)}
                      </p>
                    </div>
                    <span className="font-bold text-[#202522] tabular-nums flex-shrink-0">
                      {formatCurrency(item.quantity * item.unitPrice)}
                    </span>
                  </div>
                ))}

                {/* 3 dots indicating continuation if items exceed maxItems on capped view */}
                {!isUncapped && maxItems && transaction.items.length > maxItems && (
                  <div className="py-1 flex items-center justify-center select-none" aria-label="More items">
                    <span className="text-[14px] font-black tracking-[0.35em] text-[#929A95] pl-1 leading-none">
                      •••
                    </span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Subtotal, Payment Method, Cash Received & Change Due Summary */}
          <div className={`${hideThankYou ? 'pt-1.5 space-y-1' : 'pt-3 space-y-1.5'} border-t border-[#E1E6E2] text-[12.5px]`}>
            <div className="flex justify-between text-[#68716C]">
              <span>{t('receipt.subtotal')}</span>
              <span className="font-semibold text-[#202522] tabular-nums">
                {formatCurrency(transaction.subtotal)}
              </span>
            </div>
            <div className="flex justify-between text-[#68716C]">
              <span>{t('receipt.paymentMethod')}</span>
              <span className="font-semibold text-[#202522] uppercase">
                {transaction.paymentMethod === 'gcash'
                  ? t('common.gcash')
                  : transaction.paymentMethod === 'card'
                  ? t('common.card')
                  : t('common.cash')}
              </span>
            </div>
            {transaction.paymentMethod === 'cash' && parsedCash > 0 && (
              <>
                <div className="flex justify-between text-[#68716C]">
                  <span>{t('receipt.cashReceived')}</span>
                  <span className="font-semibold text-[#202522] tabular-nums">
                    {formatCurrency(parsedCash)}
                  </span>
                </div>
                <div className="flex justify-between text-[#202522] font-semibold pt-1 border-t border-[#F1F3F0]">
                  <span>{t('receipt.changeDue')}</span>
                  <span className="font-bold text-[#202522] tabular-nums text-[13.5px]">
                    {formatCurrency(actualChange)}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Bottom Horizontal Broken Line */}
        <div className={hideThankYou ? 'pt-0.5' : 'pt-2'}>
          <div className="w-full border-b-2 border-dashed border-[#DCE1DC]" />
        </div>

        {/* Barcode Section */}
        <div className={`flex flex-col items-center justify-center ${hideThankYou ? 'pt-1 pb-1' : 'pt-2 pb-2'}`}>
          <svg
            className={`w-56 sm:w-60 max-w-full ${hideThankYou ? 'h-8 sm:h-9' : 'h-12'}`}
            viewBox="0 0 240 46"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <rect x="2" y="0" width="3" height="46" fill="#202522" />
            <rect x="7" y="0" width="1" height="46" fill="#202522" />
            <rect x="10" y="0" width="4" height="46" fill="#202522" />
            <rect x="17" y="0" width="2" height="46" fill="#202522" />
            <rect x="21" y="0" width="1" height="46" fill="#202522" />
            <rect x="25" y="0" width="3" height="46" fill="#202522" />
            <rect x="31" y="0" width="4" height="46" fill="#202522" />
            <rect x="38" y="0" width="2" height="46" fill="#202522" />
            <rect x="43" y="0" width="1" height="46" fill="#202522" />
            <rect x="47" y="0" width="4" height="46" fill="#202522" />
            <rect x="53" y="0" width="2" height="46" fill="#202522" />
            <rect x="58" y="0" width="3" height="46" fill="#202522" />
            <rect x="64" y="0" width="1" height="46" fill="#202522" />
            <rect x="68" y="0" width="4" height="46" fill="#202522" />
            <rect x="75" y="0" width="2" height="46" fill="#202522" />
            <rect x="79" y="0" width="5" height="46" fill="#202522" />
            <rect x="87" y="0" width="1" height="46" fill="#202522" />
            <rect x="91" y="0" width="3" height="46" fill="#202522" />
            <rect x="96" y="0" width="2" height="46" fill="#202522" />
            <rect x="100" y="0" width="4" height="46" fill="#202522" />
            <rect x="107" y="0" width="1" height="46" fill="#202522" />
            <rect x="111" y="0" width="3" height="46" fill="#202522" />
            <rect x="116" y="0" width="5" height="46" fill="#202522" />
            <rect x="124" y="0" width="2" height="46" fill="#202522" />
            <rect x="128" y="0" width="4" height="46" fill="#202522" />
            <rect x="135" y="0" width="1" height="46" fill="#202522" />
            <rect x="139" y="0" width="3" height="46" fill="#202522" />
            <rect x="145" y="0" width="2" height="46" fill="#202522" />
            <rect x="150" y="0" width="5" height="46" fill="#202522" />
            <rect x="158" y="0" width="1" height="46" fill="#202522" />
            <rect x="162" y="0" width="4" height="46" fill="#202522" />
            <rect x="169" y="0" width="2" height="46" fill="#202522" />
            <rect x="174" y="0" width="3" height="46" fill="#202522" />
            <rect x="179" y="0" width="5" height="46" fill="#202522" />
            <rect x="187" y="0" width="2" height="46" fill="#202522" />
            <rect x="191" y="0" width="1" height="46" fill="#202522" />
            <rect x="195" y="0" width="4" height="46" fill="#202522" />
            <rect x="202" y="0" width="2" height="46" fill="#202522" />
            <rect x="207" y="0" width="3" height="46" fill="#202522" />
            <rect x="213" y="0" width="5" height="46" fill="#202522" />
            <rect x="221" y="0" width="1" height="46" fill="#202522" />
            <rect x="225" y="0" width="3" height="46" fill="#202522" />
            <rect x="231" y="0" width="2" height="46" fill="#202522" />
            <rect x="236" y="0" width="3" height="46" fill="#202522" />
          </svg>
          <span className="text-[10px] tracking-[0.2em] font-mono text-[#202522] font-semibold mt-1">
            {barcodeNumber}
          </span>
        </div>
      </div>

      {/* Exactly 6 Semi-Circle Holes along the bottom edge with 100% transparent cutout background */}
      <div className="flex items-stretch h-[18px] w-full select-none -mt-[1px]">
        {/* Far left corner segment */}
        <div className={`flex-1 ${cardBgClass} ${flatTop ? 'rounded-bl-[18px]' : 'rounded-bl-[24px]'}`} />

        {Array.from({ length: 6 }).map((_, idx) => (
          <React.Fragment key={idx}>
            {/* Transparent Semi-Circle Hole Cutout SVG (Radius 16px, Diameter 32px) */}
            <svg
              width={flatTop ? 28 : 32}
              height="18"
              viewBox="0 0 32 18"
              className="flex-shrink-0"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              {/* Shape that carves out an authentic empty transparent semi-circle hole */}
              <path
                d="M 0,0 L 32,0 L 32,18 A 16 16 0 0 0 0,18 L 0,0 Z"
                fill={cardSvgFill}
              />
            </svg>
            {/* Segment between holes */}
            <div
              className={`flex-1 ${cardBgClass} ${
                idx === 5 ? (flatTop ? 'rounded-br-[18px]' : 'rounded-br-[24px]') : ''
              }`}
            />
          </React.Fragment>
        ))}
        </div>
      </div>
    </div>
    </>
  );
};
