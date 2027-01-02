import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ListChecks,
  MoreVertical,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { NoteChecklistItem, NoteEntry } from '../types';
import { NOTES_STORAGE_KEY } from '../utils/storageKeys';
import { getPHTParts, PHILIPPINES_TIMEZONE } from '../utils/philippineDate';
import { generateEntityId } from '../utils/idGenerator';
import { PASTEL_CARD_PALETTE } from '../constants/pastelPalette';
import quickNotesIcon from '../assets/images/quick-notes.webp';
import { useLanguage } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

type NoteSectionKey = 'pinned' | 'today' | 'week' | 'month' | 'earlier';

const SECTION_LABEL_KEYS: Record<NoteSectionKey, TranslationKey> = {
  pinned: 'notes.sectionPinned',
  today: 'notes.sectionToday',
  week: 'notes.sectionThisWeek',
  month: 'notes.sectionThisMonth',
  earlier: 'notes.sectionEarlier',
};

const SECTION_ORDER: NoteSectionKey[] = ['pinned', 'today', 'week', 'month', 'earlier'];

const DEFAULT_NOTE_COLOR = '#EEF2F5';

const NOTE_STYLE_SWATCHES: readonly { color: string; labelKey: TranslationKey }[] = [
  { color: DEFAULT_NOTE_COLOR, labelKey: 'notes.styleGray' },
  { color: PASTEL_CARD_PALETTE[0], labelKey: 'notes.styleLavender' },
  { color: PASTEL_CARD_PALETTE[1], labelKey: 'notes.styleMint' },
  { color: PASTEL_CARD_PALETTE[2], labelKey: 'notes.styleSky' },
  { color: PASTEL_CARD_PALETTE[3], labelKey: 'notes.stylePeach' },
  { color: PASTEL_CARD_PALETTE[4], labelKey: 'notes.stylePink' },
  { color: PASTEL_CARD_PALETTE[5], labelKey: 'notes.styleButter' },
  { color: PASTEL_CARD_PALETTE[6], labelKey: 'notes.styleAqua' },
];

function getNoteBackground(color?: string): string {
  return color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : DEFAULT_NOTE_COLOR;
}

function loadNotes(): NoteEntry[] {
  try {
    const raw = localStorage.getItem(NOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (n): n is NoteEntry =>
          Boolean(n) &&
          typeof n.id === 'string' &&
          typeof n.createdAt === 'number'
      )
      .map((n) => ({
        id: n.id,
        title: typeof n.title === 'string' ? n.title : '',
        body: typeof n.body === 'string' ? n.body : '',
        checklist: Array.isArray(n.checklist)
          ? n.checklist
              .filter(
                (item): item is NoteChecklistItem =>
                  Boolean(item) &&
                  typeof item.id === 'string' &&
                  typeof item.text === 'string'
              )
              .map((item) => ({
                id: item.id,
                text: item.text,
                checked: Boolean(item.checked),
              }))
          : [],
        pinned: Boolean(n.pinned),
        color: getNoteBackground(n.color),
        createdAt: n.createdAt,
        updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : n.createdAt,
      }));
  } catch {
    return [];
  }
}

function getDefaultNoteTitle(
  epoch: number,
  tFn: (key: TranslationKey, params?: Record<string, string | number>) => string
): string {
  const parts = getPHTParts(epoch);
  const dd = String(parts.day).padStart(2, '0');
  const mm = String(parts.month).padStart(2, '0');
  return tFn('notes.defaultTitle', { date: `${dd}/${mm}` });
}

function formatNoteDate(epoch: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: PHILIPPINES_TIMEZONE,
    day: 'numeric',
    month: 'short',
  }).format(new Date(epoch));
}

function getNoteSection(epoch: number, nowEpoch: number): Exclude<NoteSectionKey, 'pinned'> {
  const nowParts = getPHTParts(nowEpoch);
  const noteParts = getPHTParts(epoch);

  if (noteParts.dateKey === nowParts.dateKey) {
    return 'today';
  }

  const nowDayStart = Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day);
  const noteDayStart = Date.UTC(noteParts.year, noteParts.month - 1, noteParts.day);
  const diffDays = Math.round((nowDayStart - noteDayStart) / (24 * 60 * 60 * 1000));

  if (diffDays >= 0 && diffDays < 7) {
    return 'week';
  }

  if (noteParts.year === nowParts.year && noteParts.month === nowParts.month) {
    return 'month';
  }

  return 'earlier';
}

type NoteBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'check'; text: string; checked: boolean };

const CHECKBOX_LINE_RE = /^- \[([ xX])\] (.*)$/;

function makeTextBlock(text = ''): NoteBlock {
  return { id: generateEntityId('txt'), type: 'text', text };
}

function makeCheckBlock(text = '', checked = false): NoteBlock {
  return { id: generateEntityId('chk'), type: 'check', text, checked };
}

function mergeAdjacentTextBlocks(blocks: NoteBlock[]): NoteBlock[] {
  const merged: NoteBlock[] = [];
  for (const block of blocks) {
    const prev = merged[merged.length - 1];
    if (block.type === 'text' && prev && prev.type === 'text') {
      merged[merged.length - 1] = {
        ...prev,
        text: `${prev.text}\n${block.text}`,
      };
    } else {
      merged.push(block);
    }
  }
  return merged.length > 0 ? merged : [makeTextBlock('')];
}

function parseNoteToBlocks(note: Pick<NoteEntry, 'body' | 'checklist'>): NoteBlock[] {
  const blocks: NoteBlock[] = [];

  // Preserve any legacy top-level checklist entries from older saved notes
  for (const item of note.checklist) {
    blocks.push({
      id: item.id || generateEntityId('chk'),
      type: 'check',
      text: item.text,
      checked: Boolean(item.checked),
    });
  }

  if (note.body.length > 0) {
    const lines = note.body.split('\n');
    let textBuffer: string[] = [];

    const flushTextBuffer = () => {
      if (textBuffer.length > 0) {
        blocks.push(makeTextBlock(textBuffer.join('\n')));
        textBuffer = [];
      }
    };

    for (const line of lines) {
      const match = line.match(CHECKBOX_LINE_RE);
      if (match) {
        flushTextBuffer();
        blocks.push(makeCheckBlock(match[2], match[1].toLowerCase() === 'x'));
      } else {
        textBuffer.push(line);
      }
    }
    flushTextBuffer();
  }

  return mergeAdjacentTextBlocks(blocks);
}

function serializeBlocksToBody(blocks: NoteBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'text') {
      parts.push(block.text);
    } else if (block.text.trim().length > 0) {
      parts.push(`- [${block.checked ? 'x' : ' '}] ${block.text}`);
    }
  }
  return parts.join('\n').trimEnd();
}

function getLineIndexAtOffset(text: string, offset: number): { lineIndex: number; colOffset: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  const before = text.slice(0, clamped);
  const lastNewline = before.lastIndexOf('\n');
  let lineIndex = 0;
  for (let i = 0; i < before.length; i++) {
    if (before.charCodeAt(i) === 10) lineIndex++;
  }
  return {
    lineIndex,
    colOffset: lastNewline === -1 ? clamped : clamped - lastNewline - 1,
  };
}

interface AutoGrowTextareaProps
  extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> {
  textareaRef?: (el: HTMLTextAreaElement | null) => void;
}

const AutoGrowTextarea: React.FC<AutoGrowTextareaProps> = ({
  value,
  textareaRef,
  className,
  onChange,
  ...rest
}) => {
  const innerRef = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  const setRefs = useCallback(
    (el: HTMLTextAreaElement | null) => {
      innerRef.current = el;
      if (textareaRef) textareaRef(el);
    },
    [textareaRef]
  );

  return (
    <textarea
      {...rest}
      ref={setRefs}
      rows={1}
      value={value}
      onChange={(e) => {
        if (onChange) onChange(e);
        syncHeight();
      }}
      className={className}
    />
  );
};

interface EditorDraft {
  id: string;
  title: string;
  blocks: NoteBlock[];
  pinned: boolean;
  color: string;
  createdAt: number;
}

function draftHasContent(draft: EditorDraft): boolean {
  if (draft.title.trim().length > 0) return true;
  return draft.blocks.some((b) => b.text.trim().length > 0);
}

function buildSavedNoteFromDraft(
  draft: EditorDraft,
  existing: NoteEntry | undefined,
  now: number
): NoteEntry | null {
  const cleanedTitle = draft.title.trim();
  const hasBlockContent = draft.blocks.some((b) => b.text.trim().length > 0);

  if (cleanedTitle.length === 0 && !hasBlockContent) return null;

  const cleanedBody = hasBlockContent ? serializeBlocksToBody(draft.blocks) : '';
  const cleanedChecklist: NoteChecklistItem[] = [];

  if (!existing) {
    return {
      id: draft.id,
      title: cleanedTitle,
      body: cleanedBody,
      checklist: cleanedChecklist,
      pinned: draft.pinned,
      color: draft.color,
      createdAt: draft.createdAt,
      updatedAt: now,
    };
  }

  const contentChanged =
    existing.title !== cleanedTitle ||
    existing.body !== cleanedBody ||
    existing.checklist.length > 0;

  const metaChanged =
    Boolean(existing.pinned) !== draft.pinned ||
    getNoteBackground(existing.color) !== draft.color;

  if (!contentChanged && !metaChanged) {
    return existing;
  }

  return {
    ...existing,
    title: cleanedTitle,
    body: cleanedBody,
    checklist: cleanedChecklist,
    pinned: draft.pinned,
    color: draft.color,
    updatedAt: contentChanged ? now : existing.updatedAt,
  };
}

export const NotesScreen: React.FC = () => {
  const { t, language } = useLanguage();
  const [notes, setNotes] = useState<NoteEntry[]>(loadNotes);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState<EditorDraft | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeBlockType, setActiveBlockType] = useState<'text' | 'check' | null>(null);

  const notesRef = useRef<NoteEntry[]>(notes);
  notesRef.current = notes;
  const draftRef = useRef<EditorDraft | null>(draft);
  draftRef.current = draft;
  const blockRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const activeSelectionRef = useRef<{
    blockId: string;
    selectionStart: number;
    selectionEnd: number;
  } | null>(null);
  const pendingFocusRef = useRef<{ blockId: string; cursorPos: number } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const persistNotes = useCallback((next: NoteEntry[]) => {
    notesRef.current = next;
    setNotes(next);
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const syncDraftToStorage = useCallback(
    (currentDraft: EditorDraft, removeIfEmpty: boolean) => {
      const currentNotes = notesRef.current;
      const existing = currentNotes.find((n) => n.id === currentDraft.id);
      const saved = buildSavedNoteFromDraft(currentDraft, existing, Date.now());

      if (!saved) {
        if (removeIfEmpty && existing) {
          persistNotes(currentNotes.filter((n) => n.id !== currentDraft.id));
        }
        return;
      }

      if (existing) {
        if (saved === existing) return;
        persistNotes(currentNotes.map((n) => (n.id === saved.id ? saved : n)));
      } else {
        persistNotes([saved, ...currentNotes]);
      }
    },
    [persistNotes]
  );

  // Auto-save whenever draft changes and contains content (so Back or exit never loses text)
  useEffect(() => {
    if (!draft) return;
    if (!draftHasContent(draft)) return;
    const timer = window.setTimeout(() => {
      syncDraftToStorage(draft, false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [draft, syncDraftToStorage]);

  // Flush any pending auto-save on unmount
  useEffect(() => {
    return () => {
      if (draftRef.current && draftHasContent(draftRef.current)) {
        syncDraftToStorage(draftRef.current, false);
      }
    };
  }, [syncDraftToStorage]);

  const openNewNote = () => {
    setIsMenuOpen(false);
    const initialBlock = makeTextBlock('');
    activeSelectionRef.current = {
      blockId: initialBlock.id,
      selectionStart: 0,
      selectionEnd: 0,
    };
    setActiveBlockType('text');
    pendingFocusRef.current = { blockId: initialBlock.id, cursorPos: 0 };
    setDraft({
      id: generateEntityId('note'),
      title: '',
      blocks: [initialBlock],
      pinned: false,
      color: DEFAULT_NOTE_COLOR,
      createdAt: Date.now(),
    });
  };

  const openExistingNote = (note: NoteEntry) => {
    setIsMenuOpen(false);
    activeSelectionRef.current = null;
    setActiveBlockType(null);
    pendingFocusRef.current = null;
    setDraft({
      id: note.id,
      title: note.title,
      blocks: parseNoteToBlocks(note),
      pinned: Boolean(note.pinned),
      color: getNoteBackground(note.color),
      createdAt: note.createdAt,
    });
  };

  const closeEditor = useCallback(() => {
    setIsMenuOpen(false);
    const currentDraft = draftRef.current;
    if (currentDraft) {
      syncDraftToStorage(currentDraft, true);
    }
    setDraft(null);
  }, [syncDraftToStorage]);

  const handleDeleteDraft = () => {
    setIsMenuOpen(false);
    const currentDraft = draftRef.current;
    if (!currentDraft) return;
    const exists = notesRef.current.some((n) => n.id === currentDraft.id);
    if (exists) {
      persistNotes(notesRef.current.filter((n) => n.id !== currentDraft.id));
      toast.success(t('notes.deleted'));
    }
    setDraft(null);
  };

  const handleTogglePin = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next: EditorDraft = { ...prev, pinned: !prev.pinned };
      if (draftHasContent(next)) {
        syncDraftToStorage(next, false);
      }
      toast.success(next.pinned ? t('notes.pinned') : t('notes.unpinned'));
      return next;
    });
    setIsMenuOpen(false);
  };

  const handleSelectColor = (color: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next: EditorDraft = { ...prev, color };
      if (draftHasContent(next)) {
        syncDraftToStorage(next, false);
      }
      return next;
    });
  };

  const recordBlockSelection = (block: NoteBlock, el: HTMLTextAreaElement) => {
    activeSelectionRef.current = {
      blockId: block.id,
      selectionStart: el.selectionStart ?? el.value.length,
      selectionEnd: el.selectionEnd ?? el.value.length,
    };
    setActiveBlockType(block.type);
  };

  const handleToggleChecklistAtCursor = () => {
    const prev = draftRef.current;
    if (!prev) return;
    const sel = activeSelectionRef.current;
    const targetIndex = sel ? prev.blocks.findIndex((b) => b.id === sel.blockId) : -1;

    // Case 1: Active inside a checklist block -> turn that line back into plain text
    if (targetIndex !== -1 && prev.blocks[targetIndex].type === 'check') {
      const current = prev.blocks[targetIndex];
      const prevBlock = prev.blocks[targetIndex - 1];
      const replacement = makeTextBlock(current.text);
      const nextBlocks = [...prev.blocks];
      nextBlocks.splice(targetIndex, 1, replacement);

      const cursorOffset = sel
        ? Math.min(sel.selectionStart, current.text.length)
        : current.text.length;

      const merged = mergeAdjacentTextBlocks(nextBlocks);
      if (prevBlock && prevBlock.type === 'text') {
        pendingFocusRef.current = {
          blockId: prevBlock.id,
          cursorPos: prevBlock.text.length + 1 + cursorOffset,
        };
      } else {
        pendingFocusRef.current = {
          blockId: replacement.id,
          cursorPos: cursorOffset,
        };
      }
      setActiveBlockType('text');
      setDraft({ ...prev, blocks: merged });
      return;
    }

    // Case 2: Active inside a text block -> convert the current line (or selected lines) in place
    if (targetIndex !== -1 && prev.blocks[targetIndex].type === 'text' && sel) {
      const current = prev.blocks[targetIndex];
      const lines = current.text.split('\n');
      const safeStart = Math.max(0, Math.min(sel.selectionStart, current.text.length));
      const safeEndRaw = Math.max(safeStart, Math.min(sel.selectionEnd, current.text.length));
      const safeEnd =
        safeEndRaw > safeStart && current.text[safeEndRaw - 1] === '\n'
          ? safeEndRaw - 1
          : safeEndRaw;

      const startPos = getLineIndexAtOffset(current.text, safeStart);
      const endPos = getLineIndexAtOffset(current.text, safeEnd);

      const beforeLines = lines.slice(0, startPos.lineIndex);
      const selectedLines = lines.slice(startPos.lineIndex, endPos.lineIndex + 1);
      const afterLines = lines.slice(endPos.lineIndex + 1);

      const inserted: NoteBlock[] = [];
      if (beforeLines.length > 0) {
        inserted.push(makeTextBlock(beforeLines.join('\n')));
      }
      const checkBlocks = selectedLines.map((line) => makeCheckBlock(line, false));
      inserted.push(...checkBlocks);
      if (afterLines.length > 0) {
        inserted.push(makeTextBlock(afterLines.join('\n')));
      }

      const firstCheck = checkBlocks[0];
      pendingFocusRef.current = {
        blockId: firstCheck.id,
        cursorPos: startPos.colOffset,
      };
      setActiveBlockType('check');

      const nextBlocks = [...prev.blocks];
      nextBlocks.splice(targetIndex, 1, ...inserted);
      setDraft({ ...prev, blocks: nextBlocks });
      return;
    }

    // Case 3: No body block focused (e.g., cursor in Title or freshly opened)
    const last = prev.blocks[prev.blocks.length - 1];
    const chk = makeCheckBlock('', false);
    pendingFocusRef.current = { blockId: chk.id, cursorPos: 0 };
    setActiveBlockType('check');
    if (last && last.type === 'text' && last.text.length === 0) {
      setDraft({ ...prev, blocks: [...prev.blocks.slice(0, -1), chk] });
    } else {
      setDraft({ ...prev, blocks: [...prev.blocks, chk] });
    }
  };

  const handleToggleChecklistItem = (blockId: string) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            blocks: prev.blocks.map((block) =>
              block.id === blockId && block.type === 'check'
                ? { ...block, checked: !block.checked }
                : block
            ),
          }
        : prev
    );
  };

  const handleUpdateBlockText = (blockId: string, text: string) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            blocks: prev.blocks.map((block) =>
              block.id === blockId ? { ...block, text } : block
            ),
          }
        : prev
    );
  };

  const handleChecklistKeyDown = (
    blockId: string,
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    const el = e.currentTarget;
    const prev = draftRef.current;
    if (!prev) return;
    const idx = prev.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;
    const current = prev.blocks[idx];
    if (current.type !== 'check') return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();

      // Enter on an empty checkbox exits checklist mode into plain text
      if (current.text.trim().length === 0) {
        const prevBlock = prev.blocks[idx - 1];
        const textBlock = makeTextBlock('');
        const nextBlocks = [...prev.blocks];
        nextBlocks.splice(idx, 1, textBlock);
        const merged = mergeAdjacentTextBlocks(nextBlocks);
        if (prevBlock && prevBlock.type === 'text') {
          pendingFocusRef.current = {
            blockId: prevBlock.id,
            cursorPos: prevBlock.text.length + 1,
          };
        } else {
          pendingFocusRef.current = { blockId: textBlock.id, cursorPos: 0 };
        }
        setActiveBlockType('text');
        setDraft({ ...prev, blocks: merged });
        return;
      }

      // Split current checkbox line at cursor into two checklist items
      const start = el.selectionStart ?? current.text.length;
      const end = el.selectionEnd ?? start;
      const head = current.text.slice(0, start);
      const tail = current.text.slice(end);
      const newItem = makeCheckBlock(tail, false);
      pendingFocusRef.current = { blockId: newItem.id, cursorPos: 0 };
      setActiveBlockType('check');

      const nextBlocks = [...prev.blocks];
      nextBlocks[idx] = { ...current, text: head };
      nextBlocks.splice(idx + 1, 0, newItem);
      setDraft({ ...prev, blocks: nextBlocks });
      return;
    }

    if (
      e.key === 'Backspace' &&
      el.selectionStart === 0 &&
      el.selectionEnd === 0
    ) {
      e.preventDefault();
      const prevBlock = prev.blocks[idx - 1];

      // Empty checkbox (not the only block): delete the row and move cursor to end of previous block
      if (current.text.length === 0 && prevBlock) {
        const nextBlocks = prev.blocks.filter((_, i) => i !== idx);
        const merged = mergeAdjacentTextBlocks(nextBlocks);
        pendingFocusRef.current = {
          blockId: prevBlock.id,
          cursorPos: prevBlock.text.length,
        };
        setActiveBlockType(prevBlock.type);
        setDraft({ ...prev, blocks: merged });
        return;
      }

      // Non-empty (or first) checkbox: remove the checkbox marker and keep/turn into plain text
      const converted = makeTextBlock(current.text);
      const nextBlocks = [...prev.blocks];
      nextBlocks.splice(idx, 1, converted);
      const merged = mergeAdjacentTextBlocks(nextBlocks);

      if (prevBlock && prevBlock.type === 'text') {
        pendingFocusRef.current = {
          blockId: prevBlock.id,
          cursorPos: prevBlock.text.length + 1,
        };
      } else {
        pendingFocusRef.current = { blockId: converted.id, cursorPos: 0 };
      }
      setActiveBlockType('text');
      setDraft({ ...prev, blocks: merged });
    }
  };

  const handleEditorCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Tapping empty space below the last block lets the user keep typing plain text
    if (e.target !== e.currentTarget) return;
    const currentDraft = draftRef.current;
    if (!currentDraft) return;
    const last = currentDraft.blocks[currentDraft.blocks.length - 1];
    if (last && last.type === 'text') {
      const el = blockRefs.current[last.id];
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
      return;
    }
    const newText = makeTextBlock('');
    pendingFocusRef.current = { blockId: newText.id, cursorPos: 0 };
    setActiveBlockType('text');
    setDraft((prev) => (prev ? { ...prev, blocks: [...prev.blocks, newText] } : prev));
  };

  // Close 3-dot menu on outside click
  useEffect(() => {
    if (!isMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [isMenuOpen]);

  // Escape closes menu first, otherwise saves & closes editor
  useEffect(() => {
    if (!draft) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isMenuOpen) {
          setIsMenuOpen(false);
        } else {
          closeEditor();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [draft, isMenuOpen, closeEditor]);

  useEffect(() => {
    if (!draft || !pendingFocusRef.current) return;
    const { blockId, cursorPos } = pendingFocusRef.current;
    pendingFocusRef.current = null;
    const el = blockRefs.current[blockId];
    if (el) {
      el.focus();
      const clamped = Math.max(0, Math.min(cursorPos, el.value.length));
      el.setSelectionRange(clamped, clamped);
      activeSelectionRef.current = {
        blockId,
        selectionStart: clamped,
        selectionEnd: clamped,
      };
    }
  }, [draft?.blocks]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredNotes = useMemo(() => {
    const sorted = [...notes].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!normalizedQuery) return sorted;
    return sorted.filter((note) => {
      const displayTitle = (note.title || getDefaultNoteTitle(note.updatedAt, t)).toLowerCase();
      const bodyMatch = note.body.toLowerCase().includes(normalizedQuery);
      const checklistMatch = note.checklist.some((item) =>
        item.text.toLowerCase().includes(normalizedQuery)
      );
      return displayTitle.includes(normalizedQuery) || bodyMatch || checklistMatch;
    });
  }, [notes, normalizedQuery, t]);

  const groupedSections = useMemo(() => {
    const nowEpoch = Date.now();
    const buckets: Record<NoteSectionKey, NoteEntry[]> = {
      pinned: [],
      today: [],
      week: [],
      month: [],
      earlier: [],
    };
    for (const note of filteredNotes) {
      if (note.pinned) {
        buckets.pinned.push(note);
      } else {
        buckets[getNoteSection(note.updatedAt, nowEpoch)].push(note);
      }
    }
    return SECTION_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
      key,
      label: t(SECTION_LABEL_KEYS[key]),
      items: buckets[key],
    }));
  }, [filteredNotes, t]);

  const editorBg = draft ? getNoteBackground(draft.color) : DEFAULT_NOTE_COLOR;

  return (
    <motion.div
      id="notes-screen-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="w-full max-w-[430px] mx-auto px-5 pt-0 flex flex-col gap-5"
      style={{
        paddingBottom: 'calc(5.75rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
      }}
    >
      {/* Top Row: Sticky Search Bar + Add Note Plus Button */}
      <div
        className="sticky top-[calc(4rem+var(--safe-area-top,env(safe-area-inset-top,0px)))] sm:top-[calc(68px+var(--safe-area-top,env(safe-area-inset-top,0px)))] z-20 -mx-5 px-5 pt-3 pb-2 -mb-2 bg-[#F7F9FB]/85 backdrop-blur-md flex items-center gap-2.5"
        style={{ WebkitBackdropFilter: 'blur(12px)' }}
      >
        <div className="relative flex-1 min-w-0">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-[#68716C]">
            <Search size={19} strokeWidth={2} />
          </div>
          <input
            id="notes-search-input"
            type="text"
            placeholder={t('notes.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-12 sm:h-12.5 pl-11.5 pr-11 bg-white border border-[#E1E6E2] rounded-full text-[14.5px] text-[#202522] placeholder:text-[#68716C]/60 focus:outline-none focus:border-[#00A652] focus:ring-2 focus:ring-inset focus:ring-[#00A652]/25 shadow-[0_2px_6px_rgba(32,37,34,0.02)] transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center cursor-pointer transition-colors"
              aria-label={language === 'fil' ? 'Burahin ang paghahanap' : 'Clear search'}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <button
          id="btn-add-note"
          type="button"
          onClick={openNewNote}
          aria-label={t('notes.newNote')}
          title={t('notes.newNote')}
          className="h-12 sm:h-12.5 px-3.5 rounded-full bg-white/95 hover:bg-white active:scale-95 border border-[#E1E6E2] shadow-[0_2px_8px_rgba(32,37,34,0.06),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-sm text-[#202522] inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
        >
          <Plus size={16} strokeWidth={2.4} className="shrink-0" />
          <img
            src={quickNotesIcon}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            className="w-[24px] h-[24px] object-contain pointer-events-none select-none shrink-0"
          />
        </button>
      </div>

      {/* Empty State */}
      {groupedSections.length === 0 ? (
        <div className="py-16 px-4 text-center flex flex-col items-center">
          <p className="text-[14.5px] font-semibold text-[#202522]">
            {notes.length > 0 ? t('notes.noMatchTitle') : t('notes.emptyTitle')}
          </p>
          <p className="text-[12.5px] text-[#68716C] mt-1 max-w-[260px] leading-relaxed">
            {notes.length > 0
              ? t('notes.noMatchBody')
              : t('notes.emptyBody')}
          </p>
          {!normalizedQuery && (
            <button
              type="button"
              onClick={openNewNote}
              className="mt-4 h-9 px-4 rounded-[14px] bg-[#00A652] hover:bg-[#008E46] text-white text-[12.5px] font-semibold cursor-pointer transition-colors"
            >
              {t('notes.newNote')}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {groupedSections.map((section) => (
            <section key={section.key} aria-label={section.label}>
              <h2 className="text-[17px] font-bold text-[#202522] mb-3 px-0.5">
                {section.label}
              </h2>

              <div className="grid grid-cols-2 gap-x-3.5 gap-y-5">
                {section.items.map((note) => {
                  const displayTitle = note.title || getDefaultNoteTitle(note.updatedAt, t);
                  const displayDate = formatNoteDate(note.updatedAt);
                  const previewBlocks = parseNoteToBlocks(note);
                  const cardBg = getNoteBackground(note.color);

                  return (
                    <button
                      key={note.id}
                      id={`note-card-${note.id}`}
                      type="button"
                      onClick={() => openExistingNote(note)}
                      aria-label={language === 'fil' ? `Buksan ang tala ${displayTitle}` : `Open note ${displayTitle}`}
                      className="group w-full flex flex-col items-center text-center cursor-pointer select-none active:scale-[0.98] transition-transform focus-visible:outline-none min-w-0"
                    >
                      {/* Note preview card (default muted gray #EEF2F5 or chosen pastel style) */}
                      <div
                        className="relative w-full aspect-square rounded-[20px] transition-colors p-3.5 text-left overflow-hidden flex flex-col gap-1"
                        style={{ backgroundColor: cardBg }}
                      >
                        {note.pinned && (
                          <span
                            aria-label={t('notes.sectionPinned')}
                            className="absolute top-2.5 right-2.5 text-[#68716C]/70"
                          >
                            <Pin size={13} strokeWidth={2.2} />
                          </span>
                        )}

                        <div className={`flex flex-col gap-1 w-full ${note.pinned ? 'pr-4' : ''}`}>
                          {previewBlocks.slice(0, 8).map((block) =>
                            block.type === 'check' ? (
                              <div
                                key={block.id}
                                className="flex items-start gap-1.5 min-w-0"
                              >
                                <span
                                  aria-hidden="true"
                                  className={`mt-[2px] w-3.5 h-3.5 rounded-[4px] shrink-0 flex items-center justify-center ${
                                    block.checked
                                      ? 'bg-[#8E9791] text-white'
                                      : 'border-[1.4px] border-[#4B524D]/70 bg-transparent'
                                  }`}
                                >
                                  {block.checked && <Check size={9} strokeWidth={3} />}
                                </span>
                                <span
                                  className={`text-[12px] leading-[1.35] break-words line-clamp-2 min-w-0 ${
                                    block.checked
                                      ? 'text-[#8E9791] line-through'
                                      : 'text-[#202522]'
                                  }`}
                                >
                                  {block.text}
                                </span>
                              </div>
                            ) : block.text.trim().length > 0 ? (
                              <p
                                key={block.id}
                                className="text-[12.5px] leading-[1.45] text-[#202522] whitespace-pre-wrap break-words w-full"
                              >
                                {block.text}
                              </p>
                            ) : null
                          )}
                        </div>

                        {/* Soft bottom fade matching card background */}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-8"
                          style={{
                            background: `linear-gradient(to top, ${cardBg} 15%, transparent 100%)`,
                          }}
                        />
                      </div>

                      {/* Centered Title & Date beneath card */}
                      <p
                        className="mt-2 w-full px-1 text-[14.5px] font-bold text-[#202522] leading-snug truncate"
                        title={displayTitle}
                      >
                        {displayTitle}
                      </p>
                      <p className="mt-0.5 text-[12px] font-medium text-[#68716C] leading-tight">
                        {displayDate}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Full-Screen Seamless Note Editor (auto-saves as you type) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {draft && (
              <motion.div
                id="note-editor-overlay"
                role="dialog"
                aria-modal="true"
                aria-label={language === 'fil' ? 'Editor ng tala' : 'Note editor'}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 16 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="fixed inset-0 z-50 flex flex-col items-center transition-colors duration-200"
                style={{ backgroundColor: editorBg }}
              >
                <div className="w-full max-w-[430px] flex-1 flex flex-col min-h-0">
                  {/* Editor Top Bar */}
                  <header
                    className="sticky top-0 z-20 w-full backdrop-blur-md px-4 pb-2 flex items-center justify-between gap-2 shrink-0 transition-colors duration-200"
                    style={{
                      backgroundColor: `${editorBg}e6`,
                      paddingTop:
                        'calc(var(--safe-area-top, env(safe-area-inset-top, 0px)) + 12px)',
                    }}
                  >
                    <button
                      id="btn-note-back"
                      type="button"
                      onClick={closeEditor}
                      aria-label={t('common.back')}
                      className="w-10 h-10 -ml-1 rounded-full hover:bg-black/5 active:scale-95 text-[#202522] flex items-center justify-center cursor-pointer transition-all"
                    >
                      <ArrowLeft size={24} strokeWidth={2.2} />
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        id="btn-note-add-checklist"
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={handleToggleChecklistAtCursor}
                        aria-label={
                          activeBlockType === 'check'
                            ? language === 'fil'
                              ? 'Gawing simpleng teksto'
                              : 'Convert line to plain text'
                            : language === 'fil'
                            ? 'Gawing checklist'
                            : 'Turn line into checklist'
                        }
                        aria-pressed={activeBlockType === 'check'}
                        title={
                          activeBlockType === 'check'
                            ? language === 'fil'
                              ? 'Gawing simpleng teksto'
                              : 'Convert line to plain text'
                            : language === 'fil'
                            ? 'Gawing checklist'
                            : 'Turn line into checklist'
                        }
                        className={`w-10 h-10 rounded-full active:scale-95 flex items-center justify-center cursor-pointer transition-all ${
                          activeBlockType === 'check'
                            ? 'bg-[#00A652]/15 text-[#00A652]'
                            : 'hover:bg-black/5 text-[#202522]'
                        }`}
                      >
                        <ListChecks size={20} strokeWidth={2} />
                      </button>

                      {/* 3-Dot Vertical Options Menu (Pin, Note style, Delete) */}
                      <div ref={menuContainerRef} className="relative">
                        <button
                          id="btn-note-options"
                          type="button"
                          onClick={() => setIsMenuOpen((prev) => !prev)}
                          aria-label={language === 'fil' ? 'Mga opsyon ng tala' : 'Note options'}
                          aria-haspopup="menu"
                          aria-expanded={isMenuOpen}
                          className="w-10 h-10 -mr-1 rounded-full hover:bg-black/5 active:scale-95 text-[#202522] flex items-center justify-center cursor-pointer transition-all"
                        >
                          <MoreVertical size={20} strokeWidth={2.2} />
                        </button>

                        <AnimatePresence>
                          {isMenuOpen && (
                            <motion.div
                              id="note-options-menu"
                              role="menu"
                              initial={{ opacity: 0, scale: 0.95, y: -4 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95, y: -4 }}
                              transition={{ duration: 0.14, ease: 'easeOut' }}
                              className="absolute right-0 top-11 w-[216px] rounded-2xl bg-white border border-[#E1E6E2] shadow-[0_12px_32px_rgba(32,37,34,0.14)] overflow-hidden py-1.5 z-30"
                            >
                              {/* Pin / Unpin */}
                              <button
                                id="btn-note-pin"
                                type="button"
                                role="menuitem"
                                onClick={handleTogglePin}
                                className="w-full px-3.5 py-2.5 flex items-center gap-3 text-[14px] font-medium text-[#202522] hover:bg-[#F5F7F6] active:bg-[#EEF1F0] transition-colors cursor-pointer"
                              >
                                {draft.pinned ? (
                                  <PinOff size={17} strokeWidth={2} className="text-[#68716C]" />
                                ) : (
                                  <Pin size={17} strokeWidth={2} className="text-[#68716C]" />
                                )}
                                <span>{draft.pinned ? t('notes.unpinNote') : t('notes.pinNote')}</span>
                              </button>

                              {/* Note Style Color Picker */}
                              <div className="px-3.5 py-2.5 border-y border-[#F0F2F0] my-1">
                                <p className="text-[11.5px] font-semibold text-[#68716C] mb-2">
                                  {t('notes.noteStyle')}
                                </p>
                                <div className="grid grid-cols-4 gap-2">
                                  {NOTE_STYLE_SWATCHES.map((swatch) => {
                                    const isActive = draft.color === swatch.color;
                                    const swatchLabel = t(swatch.labelKey);
                                    return (
                                      <button
                                        key={swatch.color}
                                        type="button"
                                        onClick={() => handleSelectColor(swatch.color)}
                                        aria-label={swatchLabel}
                                        title={swatchLabel}
                                        className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-90 border ${
                                          isActive
                                            ? 'border-[#00A652] ring-2 ring-[#00A652]/25'
                                            : 'border-black/10 hover:scale-105'
                                        }`}
                                        style={{ backgroundColor: swatch.color }}
                                      >
                                        {isActive && (
                                          <Check size={14} strokeWidth={2.8} className="text-[#00A652]" />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Delete */}
                              <button
                                id="btn-note-delete"
                                type="button"
                                role="menuitem"
                                onClick={handleDeleteDraft}
                                className="w-full px-3.5 py-2.5 flex items-center gap-3 text-[14px] font-medium text-[#D94841] hover:bg-red-50 active:bg-red-100/70 transition-colors cursor-pointer"
                              >
                                <Trash2 size={17} strokeWidth={2} />
                                <span>{t('notes.deleteNote')}</span>
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                  </header>

                  {/* Scrollable Seamless Editor Page */}
                  <div
                    onClick={handleEditorCanvasClick}
                    className="flex-1 overflow-y-auto px-5 pt-2 flex flex-col gap-2 cursor-text"
                    style={{
                      paddingBottom:
                        'calc(2.5rem + var(--safe-area-bottom, env(safe-area-inset-bottom, 0px)))',
                    }}
                  >
                    <input
                      id="note-title-input"
                      type="text"
                      value={draft.title}
                      onFocus={() => {
                        activeSelectionRef.current = null;
                        setActiveBlockType(null);
                      }}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev ? { ...prev, title: e.target.value } : prev
                        )
                      }
                      placeholder={getDefaultNoteTitle(draft.createdAt, t)}
                      className="w-full bg-transparent text-[22px] font-bold text-[#202522] placeholder:text-[#8E9791]/75 focus:outline-none tracking-[-0.02em] pb-1"
                    />

                    {/* Ordered Inline Text & Checklist Blocks */}
                    {draft.blocks.map((block, index) => {
                      const isOnlyEmptyText =
                        draft.blocks.length === 1 &&
                        block.type === 'text' &&
                        block.text.length === 0;

                      if (block.type === 'check') {
                        return (
                          <div
                            key={block.id}
                            className="flex items-start gap-2.5 py-0.5"
                          >
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleToggleChecklistItem(block.id)}
                              aria-label={
                                block.checked
                                  ? language === 'fil'
                                    ? 'Alisin ang tsek'
                                    : 'Uncheck item'
                                  : language === 'fil'
                                  ? 'Lagyan ng tsek'
                                  : 'Check item'
                              }
                              className={`mt-[3px] w-5 h-5 rounded-[6px] shrink-0 flex items-center justify-center cursor-pointer transition-colors ${
                                block.checked
                                  ? 'bg-[#00A652] text-white'
                                  : 'border-[1.75px] border-[#68716C] bg-white/70 hover:border-[#00A652]'
                              }`}
                            >
                              {block.checked && (
                                <Check size={12} strokeWidth={3} />
                              )}
                            </button>

                            <AutoGrowTextarea
                              id={`note-chk-input-${block.id}`}
                              textareaRef={(el) => {
                                if (el) blockRefs.current[block.id] = el;
                                else delete blockRefs.current[block.id];
                              }}
                              value={block.text}
                              onFocus={(e) => recordBlockSelection(block, e.currentTarget)}
                              onClick={(e) => recordBlockSelection(block, e.currentTarget)}
                              onKeyUp={(e) => recordBlockSelection(block, e.currentTarget)}
                              onSelect={(e) => recordBlockSelection(block, e.currentTarget)}
                              onChange={(e) => {
                                handleUpdateBlockText(block.id, e.target.value);
                                recordBlockSelection(block, e.currentTarget);
                              }}
                              onKeyDown={(e) => handleChecklistKeyDown(block.id, e)}
                              placeholder={t('notes.listItemPlaceholder')}
                              className={`flex-1 min-w-0 bg-transparent text-[15px] leading-relaxed focus:outline-none resize-none overflow-hidden placeholder:text-[#8E9791]/70 ${
                                block.checked
                                  ? 'text-[#8E9791] line-through'
                                  : 'text-[#202522]'
                              }`}
                            />
                          </div>
                        );
                      }

                      return (
                        <AutoGrowTextarea
                          key={block.id}
                          id={index === 0 ? 'note-body-input' : `note-txt-input-${block.id}`}
                          textareaRef={(el) => {
                            if (el) blockRefs.current[block.id] = el;
                            else delete blockRefs.current[block.id];
                          }}
                          value={block.text}
                          onFocus={(e) => recordBlockSelection(block, e.currentTarget)}
                          onClick={(e) => recordBlockSelection(block, e.currentTarget)}
                          onKeyUp={(e) => recordBlockSelection(block, e.currentTarget)}
                          onSelect={(e) => recordBlockSelection(block, e.currentTarget)}
                          onChange={(e) => {
                            handleUpdateBlockText(block.id, e.target.value);
                            recordBlockSelection(block, e.currentTarget);
                          }}
                          placeholder={isOnlyEmptyText ? t('notes.writeNotePlaceholder') : ''}
                          className="w-full bg-transparent text-[15px] leading-relaxed text-[#202522] placeholder:text-[#8E9791]/75 focus:outline-none resize-none overflow-hidden"
                        />
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.div>
  );
};
