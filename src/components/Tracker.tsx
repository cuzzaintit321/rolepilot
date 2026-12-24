'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock3,
  Cloud,
  CloudOff,
  Compass,
  ExternalLink,
  FileSpreadsheet,
  Flag,
  History,
  LayoutDashboard,
  ListFilter,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppError,
  EMPTY_DRAFT,
  STATUSES,
  alertsFor,
  daysBetween,
  duplicateReason,
  formatDate,
  localDate,
  newId,
  normalizeText,
  safeUrl,
  validateDraft,
  validateWarningDays,
} from '../lib/domain';
import type { Alert, Application, Draft, Snapshot, Status } from '../lib/domain';
import { CSV_COLUMNS, exportCsv, readCsv } from '../lib/csv';
import type { ImportRow } from '../lib/csv';
import type { Store } from '../lib/client-store';

type View = 'overview' | 'applications' | 'followups' | 'activity';
type Props = {
  store: Store;
  user: { name: string; email?: string };
  onSignOut?: () => void;
  onStorage?: () => void;
  demo?: boolean;
};
type Toast = { text: string; action?: () => void; label?: string };

const tones: Record<Status, string> = {
  Saved: 'slate',
  Applied: 'blue',
  Assessment: 'purple',
  Interview: 'amber',
  Offer: 'green',
  Rejected: 'red',
  Withdrawn: 'slate',
};

function Badge({ status }: { status: Status }) {
  return (
    <span className={`badge ${tones[status]}`}>
      <i aria-hidden="true" />
      {status}
    </span>
  );
}

function saveFile(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}

function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    return () => {
      if (dialog?.open) {
        dialog.close();
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'wide' : ''}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-label={title}
    >
      <div className="modal-body">
        <div className="modal-heading">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export default function Tracker({ store, user, onSignOut, onStorage, demo = false }: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ applications: [], warningDays: 3 });
  const [loaded, setLoaded] = useState(false);
  const [sync, setSync] = useState<'loading' | 'ok' | 'error'>('loading');
  const [error, setError] = useState('');
  const [lastSync, setLastSync] = useState('');
  const [view, setView] = useState<View>('overview');
  const [filter, setFilter] = useState<Status | 'All' | 'Active'>('All');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('updatedAt');
  const [today, setToday] = useState('');
  const [editor, setEditor] = useState<{ record: Application | null; focus?: string } | null>(null);
  const [deleting, setDeleting] = useState<Application | null>(null);
  const [settings, setSettings] = useState(false);
  const [imports, setImports] = useState<ImportRow[] | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  const refresh = useCallback(
    async (quiet = false) => {
      const seq = ++loadSeqRef.current;
      if (!quiet) setSync('loading');
      try {
        const s = await store.load();
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setSnapshot(s);
        setLoaded(true);
        setSync('ok');
        setLastSync(
          new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
        );
        setError('');
      } catch (e) {
        if (!mountedRef.current || seq !== loadSeqRef.current) return;
        setSync('error');
        setError(message(e));
      }
    },
    [store],
  );

  useEffect(() => {
    mountedRef.current = true;
    setToday(localDate());
    void refresh();
    const tick = setInterval(() => {
      setToday(localDate());
      if (document.visibilityState === 'visible') void refresh(true);
    }, 10000);
    const focus = () => {
      setToday(localDate());
      void refresh(true);
    };
    window.addEventListener('focus', focus);
    const unsub = store.subscribe?.(() => void refresh(true));
    return () => {
      mountedRef.current = false;
      clearInterval(tick);
      window.removeEventListener('focus', focus);
      unsub?.();
    };
  }, [store, refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6500);
    return () => clearTimeout(t);
  }, [toast]);

  const apps = snapshot.applications;
  const counts = useMemo(
    () =>
      Object.fromEntries(STATUSES.map((s) => [s, apps.filter((a) => a.status === s).length])) as Record<
        Status,
        number
      >,
    [apps],
  );
  const alerts = useMemo(
    () => (today ? alertsFor(apps, snapshot.warningDays, today) : []),
    [apps, snapshot.warningDays, today],
  );
  const allReminders = useMemo(
    () => (today ? alertsFor(apps, 100000, today) : []),
    [apps, today],
  );
  const active = useMemo(
    () => apps.filter((a) => ['Applied', 'Assessment', 'Interview'].includes(a.status)).length,
    [apps],
  );

  const filtered = useMemo(
    () =>
      apps
        .filter(
          (a) =>
            (filter === 'All' ||
              (filter === 'Active'
                ? ['Applied', 'Assessment', 'Interview'].includes(a.status)
                : a.status === filter)) &&
            normalizeText([a.company, a.jobTitle, a.location, a.notes].join(' ')).includes(
              normalizeText(search),
            ),
        )
        .sort((a, b) => {
          if (sort === 'updatedAt') return b.updatedAt.localeCompare(a.updatedAt);
          const av = String(a[sort as keyof Application] || '');
          const bv = String(b[sort as keyof Application] || '');
          if (!av) return bv ? 1 : 0;
          if (!bv) return -1;
          return av.localeCompare(bv) || a.company.localeCompare(b.company);
        }),
    [apps, filter, search, sort],
  );

  const history = useMemo(
    () =>
      apps
        .flatMap((a) => a.activityHistory.map((e) => ({ ...e, app: a })))
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    [apps],
  );

  const navigate = (v: View) => {
    setView(v);
    setFilter('All');
    setSearch('');
  };

  function exportAll() {
    saveFile(`applications-${localDate()}.csv`, exportCsv(apps));
    setToast({
      text: `Exported ${apps.length} application${apps.length === 1 ? '' : 's'} with activity history.`,
    });
  }

  async function importFile(file: File) {
    try {
      if (file.size > 5_000_000) throw new Error('Use a CSV smaller than 5 MB.');
      const rows = readCsv(await file.text());
      const earlier: Application[] = [];
      for (const row of rows) {
        if (!row.record) continue;
        const existing = apps.find((a) => a.id === row.record!.id);
        const repeated = earlier.some((a) => a.id === row.record!.id);
        const matches = [...apps, ...earlier].filter(
          (a) => a.id !== existing?.id && duplicateReason(row.record!, a),
        );
        if (existing) {
          row.warnings.push('Existing ID — choose whether to update');
          row.revision = existing.revision;
        }
        if (repeated) row.warnings.push('ID is repeated in this file — save a copy or skip');
        if (matches.length) {
          row.warnings.push(`Possible duplicate: ${matches[0].company} · ${matches[0].jobTitle}`);
        }
        if (row.warnings.length) row.decision = 'skip';
        earlier.push(row.record);
      }
      setImports(rows);
    } catch (e) {
      setToast({ text: message(e) });
    }
  }

  async function commitImport() {
    if (!imports) return;
    setImportBusy(true);
    let done = 0;
    let failed = 0;
    let working = imports.map((row) => ({ ...row }));

    for (let i = 0; i < working.length; i++) {
      const row = working[i];
      if (!row.record || row.decision === 'skip' || row.done) continue;
      const id = row.decision === 'copy' ? row.targetId || newId() : row.record.id;
      try {
        await store.mutate({
          action: 'import',
          record: { ...row.record, id },
          decision: row.decision,
          revision: row.revision,
        });
        working = working.map((item, idx) =>
          idx === i ? { ...item, targetId: id, done: true, error: '' } : item,
        );
        done++;
      } catch (e) {
        working = working.map((item, idx) =>
          idx === i ? { ...item, targetId: id, error: message(e) } : item,
        );
        failed++;
      }
      setImports(working);
    }

    await refresh(true);
    setImportBusy(false);
    setToast({
      text: `${done} imported${failed ? `; ${failed} need review` : ' successfully'}.`,
    });
    if (!failed) setImports(null);
  }

  async function follow(app: Application) {
    setBusy(true);
    try {
      const next = await store.mutate({
        action: 'followup',
        id: app.id,
        revision: app.revision,
        date: localDate(),
      });
      await refresh(true);
      setToast({
        text: 'Follow-up recorded. Reminder cleared.',
        label: 'Schedule another',
        action: () => next && setEditor({ record: next, focus: 'followUpDate' }),
      });
    } catch (e) {
      setToast({ text: message(e) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await store.mutate({ action: 'delete', id: deleting.id, revision: deleting.revision });
      setDeleting(null);
      await refresh(true);
      setToast({ text: 'Application deleted.' });
    } catch (e) {
      setToast({ text: message(e) });
    } finally {
      setBusy(false);
    }
  }

  const nav = [
    { id: 'overview' as const, label: 'Overview', icon: LayoutDashboard },
    { id: 'applications' as const, label: 'Applications', icon: BriefcaseBusiness },
    { id: 'followups' as const, label: 'Reminders', icon: CalendarDays },
    { id: 'activity' as const, label: 'Activity', icon: History },
  ];

  const pageTitles = {
    overview: 'Your next move.',
    applications: 'Every opportunity, organized.',
    followups: 'Stay one step ahead.',
    activity: 'Progress, recorded.',
  };

  function alertCard(a: Alert) {
    return (
      <div className={`alert-item ${a.days < 0 ? 'overdue' : ''}`} key={a.key}>
        <span
          className={`alert-icon ${a.days < 0 ? 'red' : a.days === 0 ? 'amber' : 'green'}`}
          aria-hidden="true"
        >
          <CalendarDays size={18} />
        </span>
        <div className="alert-copy">
          <button
            type="button"
            className="text-button strong"
            onClick={() => setEditor({ record: a.app })}
          >
            {a.app.company} <span>· {a.app.jobTitle}</span>
          </button>
          <div>
            {a.field === 'deadline' ? 'Application deadline' : 'Follow-up'}{' '}
            <span className="dot-divider">·</span> {formatDate(a.date)}
          </div>
        </div>
        <span className={`urgency ${a.days < 0 ? 'red' : a.days === 0 ? 'amber' : ''}`}>
          {a.days > snapshot.warningDays ? 'Upcoming' : a.label}
        </span>
        <div className="alert-actions">
          <button
            type="button"
            className="icon-button"
            title="Edit reminder date"
            aria-label={`Edit reminder for ${a.app.company}`}
            onClick={() => setEditor({ record: a.app, focus: a.field })}
          >
            <CalendarDays size={16} aria-hidden="true" />
          </button>
          {a.field === 'followUpDate' && (
            <button
              type="button"
              disabled={busy}
              className="icon-button"
              title="Mark followed up"
              aria-label={`Mark ${a.app.company} followed up`}
              onClick={() => void follow(a.app)}
            >
              <Check size={18} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            title="Open application"
            aria-label={`Open ${a.app.company} application`}
            onClick={() => setEditor({ record: a.app })}
          >
            <ArrowUpRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <aside className="sidebar">
        <a
          className="brand"
          href="#main-content"
          onClick={(e) => {
            e.preventDefault();
            navigate('overview');
          }}
        >
          <span className="brand-mark" aria-hidden="true">
            <Compass size={24} />
          </span>
          <span className="brand-wordmark">
            RolePilot<span>APPLICATION TRACKER</span>
          </span>
        </a>
        <div className="workspace-label">
          YOUR WORKSPACE <span>01</span>
        </div>
        <nav aria-label="Main navigation">
          {nav.map((n) => (
            <button
              type="button"
              key={n.id}
              aria-current={view === n.id ? 'page' : undefined}
              className={`nav-item ${view === n.id ? 'selected' : ''}`}
              onClick={() => navigate(n.id)}
            >
              <n.icon size={19} aria-hidden="true" />
              <span>{n.label}</span>
              {n.id === 'applications' && <b>{apps.length}</b>}
              {n.id === 'followups' && alerts.length > 0 && (
                <b className="mint-count">{alerts.length}</b>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-note">
          <div className="note-orbit" aria-hidden="true">
            <Target size={26} />
          </div>
          <p>
            Build momentum.
            <br />
            <strong>Find your next chapter.</strong>
          </p>
          <span>One application at a time.</span>
        </div>

        <div className="sidebar-bottom">
          <button type="button" className="nav-item" onClick={() => fileRef.current?.click()}>
            <ArrowUpFromLine size={18} aria-hidden="true" />
            <span>Import applications</span>
          </button>
          <button type="button" className="nav-item" onClick={exportAll} disabled={!loaded}>
            <ArrowDownToLine size={18} aria-hidden="true" />
            <span>Export backup</span>
          </button>
          <button type="button" className="nav-item" onClick={() => setSettings(true)}>
            <Settings2 size={18} aria-hidden="true" />
            <span>Settings</span>
          </button>
          <div className="profile">
            <span className="avatar" aria-hidden="true">
              {user.name
                .split(/[ @]/)
                .filter(Boolean)
                .slice(0, 2)
                .map((x) => x[0])
                .join('')
                .toUpperCase()}
            </span>
            <div>
              <strong>{user.name}</strong>
              <span>
                {demo
                  ? 'Demo workspace'
                  : store.mode === 'local'
                    ? 'Browser workspace'
                    : 'Private workspace'}
              </span>
            </div>
            {onSignOut && (
              <button
                type="button"
                className="icon-button"
                aria-label="Sign out"
                title="Sign out"
                onClick={onSignOut}
              >
                <LogOut size={17} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <Compass size={18} aria-hidden="true" />
            <span>Workspace</span>
            <ChevronRight size={14} aria-hidden="true" />
            <strong>{nav.find((n) => n.id === view)?.label}</strong>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              onClick={() => void refresh()}
              className={`sync-status ${sync === 'error' ? 'sync-error' : ''}`}
              title={
                lastSync
                  ? `Last checked ${lastSync}. Cloud updates refresh every 10 seconds.`
                  : 'Refresh data'
              }
            >
              {sync === 'error' ? (
                <CloudOff size={15} aria-hidden="true" />
              ) : sync === 'loading' ? (
                <RefreshCw size={14} className="spin" aria-hidden="true" />
              ) : store.mode === 'cloud' ? (
                <Cloud size={15} aria-hidden="true" />
              ) : (
                <ShieldCheck size={15} aria-hidden="true" />
              )}
              <span>
                {sync === 'error'
                  ? 'Sync failed'
                  : sync === 'loading'
                    ? 'Loading'
                    : store.mode === 'cloud'
                      ? 'Cloud saved'
                      : 'Saved in browser'}
              </span>
            </button>
            <span className="topbar-separator" aria-hidden="true" />
            <button
              type="button"
              className="icon-button"
              onClick={() => setSettings(true)}
              aria-label="Settings"
            >
              <Settings2 size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main id="main-content" className="main-content" tabIndex={-1}>
          {store.mode === 'local' && (
            <div className="mode-banner">
              <ShieldCheck size={17} aria-hidden="true" />
              <span>
                <strong>{demo ? 'Local demo' : 'Local workspace'}.</strong> Data stays in this
                browser. Export a backup to keep a copy.
              </span>
              {onStorage && (
                <button type="button" onClick={onStorage}>
                  {demo ? 'Open cloud workspace' : 'Connect cloud'}
                  <ArrowUpRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {error && (
            <div className="error-banner" role="alert">
              <CloudOff size={18} aria-hidden="true" />
              <span>{error}</span>
              <button type="button" onClick={() => void refresh()}>
                Retry
              </button>
            </div>
          )}

          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span className="tiny-line" aria-hidden="true" />{' '}
                {today
                  ? new Date(`${today}T12:00:00`).toLocaleDateString(undefined, {
                      weekday: 'long',
                      month: 'long',
                      day: 'numeric',
                    })
                  : 'YOUR JOB SEARCH'}
              </div>
              <h1>{pageTitles[view]}</h1>
              <p>
                {view === 'overview'
                  ? 'A little structure. A clearer path forward.'
                  : view === 'applications'
                    ? 'Your applications, from first save to final offer.'
                    : view === 'followups'
                      ? 'Deadlines and follow-ups that deserve your attention.'
                      : 'A timeline of your applications and the steps you’ve taken.'}
              </p>
            </div>
            <button
              type="button"
              className="primary-button"
              onClick={() => setEditor({ record: null })}
              disabled={!loaded}
            >
              <Plus size={19} aria-hidden="true" />
              Add application
            </button>
          </div>

          {view === 'overview' && (
            <>
              <div className="stats-grid">
                <button
                  type="button"
                  className="stat-card"
                  onClick={() => navigate('applications')}
                >
                  <div>
                    <span>All applications</span>
                    <BriefcaseBusiness size={18} aria-hidden="true" />
                  </div>
                  <strong>{loaded ? apps.length : '—'}</strong>
                  <p>
                    Your full opportunity list
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </p>
                </button>
                <button
                  type="button"
                  className="stat-card"
                  onClick={() => {
                    navigate('applications');
                    setFilter('Active');
                  }}
                >
                  <div>
                    <span>In progress</span>
                    <span className="stat-dot blue-dot" aria-hidden="true" />
                  </div>
                  <strong>{loaded ? active : '—'}</strong>
                  <p>
                    Applied, assessment & interview
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </p>
                </button>
                <button
                  type="button"
                  className="stat-card"
                  onClick={() => {
                    navigate('applications');
                    setFilter('Interview');
                  }}
                >
                  <div>
                    <span>Interviews</span>
                    <span className="stat-dot amber-dot" aria-hidden="true" />
                  </div>
                  <strong>{loaded ? counts.Interview : '—'}</strong>
                  <p>
                    Conversations in motion
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </p>
                </button>
                <button
                  type="button"
                  className="stat-card highlight"
                  onClick={() => {
                    navigate('applications');
                    setFilter('Offer');
                  }}
                >
                  <div>
                    <span>Offers</span>
                    <Flag size={18} aria-hidden="true" />
                  </div>
                  <strong>{loaded ? counts.Offer : '—'}</strong>
                  <p>
                    The next chapter is closer
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </p>
                </button>
              </div>

              <section className="panel next-panel">
                <div className="section-heading">
                  <div className="section-title">
                    <span className="section-icon" aria-hidden="true">
                      <Clock3 size={17} />
                    </span>
                    <h2>Up next</h2>
                    {alerts.length > 0 && <span className="count-chip">{alerts.length}</span>}
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => navigate('followups')}
                  >
                    All reminders
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </div>
                {alerts.length ? (
                  alerts.slice(0, 3).map(alertCard)
                ) : (
                  <div className="all-clear">
                    <span className="clear-icon" aria-hidden="true">
                      <CheckCheck size={21} />
                    </span>
                    <div>
                      <strong>{loaded ? 'You’re all clear.' : 'Checking your workspace…'}</strong>
                      <p>
                        {loaded
                          ? `No deadlines or follow-ups due in the next ${snapshot.warningDays} days.`
                          : 'Your saved applications will appear shortly.'}
                      </p>
                    </div>
                    <span className="quiet-label">ROOM TO FOCUS</span>
                  </div>
                )}
              </section>
            </>
          )}

          {(view === 'overview' || view === 'applications') && (
            <section className="panel applications-panel">
              <div className="section-heading">
                <div className="section-title">
                  <h2>Applications</h2>
                  <span className="count-chip">{apps.length}</span>
                </div>
                <div className="section-tools">
                  <button
                    type="button"
                    className="secondary-button small"
                    onClick={() => fileRef.current?.click()}
                  >
                    <ArrowUpFromLine size={15} aria-hidden="true" />
                    Import
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    title="Export all applications"
                    aria-label="Export all applications"
                    onClick={exportAll}
                    disabled={!loaded}
                  >
                    <ArrowDownToLine size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="status-tabs" role="group" aria-label="Filter by status">
                {(['All', 'Active', ...STATUSES] as const).map((s) => (
                  <button
                    type="button"
                    key={s}
                    aria-pressed={filter === s}
                    className={filter === s ? 'active' : ''}
                    onClick={() => setFilter(s)}
                  >
                    {s === 'Active' ? 'In progress' : s}
                    <span>{s === 'All' ? apps.length : s === 'Active' ? active : counts[s]}</span>
                  </button>
                ))}
              </div>

              <div className="table-toolbar">
                <label className="search-field">
                  <Search size={17} aria-hidden="true" />
                  <input
                    aria-label="Search applications"
                    value={search}
                    placeholder="Search company, role, or notes…"
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Clear search"
                      onClick={() => setSearch('')}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  )}
                </label>
                <label className="sort-control">
                  <ListFilter size={16} aria-hidden="true" />
                  <span>Sort:</span>
                  <select
                    aria-label="Sort applications"
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                  >
                    <option value="updatedAt">Recently updated</option>
                    <option value="company">Company</option>
                    <option value="deadline">Deadline</option>
                    <option value="followUpDate">Follow-up date</option>
                    <option value="applicationDate">Application date</option>
                    <option value="status">Status</option>
                  </select>
                  <ChevronDown size={13} aria-hidden="true" />
                </label>
              </div>

              {!loaded ? (
                <div className="empty-state">
                  <span className="empty-icon" aria-hidden="true">
                    <RefreshCw className={sync === 'loading' ? 'spin' : ''} />
                  </span>
                  <h3>
                    {sync === 'error' ? 'Your workspace couldn’t load' : 'Getting things ready'}
                  </h3>
                  <p>
                    {sync === 'error'
                      ? 'Retry the connection to view your applications.'
                      : 'Loading your applications…'}
                  </p>
                  {sync === 'error' && (
                    <button type="button" className="secondary-button" onClick={() => void refresh()}>
                      Retry
                    </button>
                  )}
                </div>
              ) : !filtered.length ? (
                <div className="empty-state">
                  <div className="empty-art" aria-hidden="true">
                    <div className="art-card back" />
                    <div className="art-card front">
                      <span className="art-logo">
                        <BriefcaseBusiness size={23} />
                      </span>
                      <span className="art-lines">
                        <i />
                        <i />
                      </span>
                      <span className="art-check">
                        <Check size={14} />
                      </span>
                    </div>
                    <span className="art-spark">
                      <Sparkles size={18} />
                    </span>
                  </div>
                  <div className="eyebrow">{apps.length ? 'FIND YOUR FOCUS' : 'A FRESH START'}</div>
                  <h3>
                    {apps.length
                      ? 'No matches this time.'
                      : 'Big things start with one application.'}
                  </h3>
                  <p>
                    {apps.length
                      ? 'Try another search or clear the status filter.'
                      : 'Save an opportunity, track your progress, and give every next step a home.'}
                  </p>
                  {apps.length ? (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setSearch('');
                        setFilter('All');
                      }}
                    >
                      Clear filters
                    </button>
                  ) : (
                    <div className="empty-buttons">
                      <button
                        type="button"
                        className="primary-button"
                        onClick={() => setEditor({ record: null })}
                      >
                        <Plus size={17} aria-hidden="true" />
                        Add your first application
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => fileRef.current?.click()}
                      >
                        Import a CSV
                        <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                  <div className="empty-features">
                    <span>
                      <ShieldCheck size={14} aria-hidden="true" />
                      Private by default
                    </span>
                    <span>
                      <History size={14} aria-hidden="true" />
                      Every step recorded
                    </span>
                    <span>
                      <ArrowDownToLine size={14} aria-hidden="true" />
                      Your data, exportable
                    </span>
                  </div>
                </div>
              ) : (
                <>
                  <div className="desktop-table">
                    <table>
                      <thead>
                        <tr>
                          <th>
                            <button type="button" onClick={() => setSort('company')}>
                              COMPANY & ROLE
                            </button>
                          </th>
                          <th>
                            <button type="button" onClick={() => setSort('status')}>
                              STATUS
                            </button>
                          </th>
                          <th>LOCATION</th>
                          <th>
                            <button type="button" onClick={() => setSort('applicationDate')}>
                              APPLIED
                            </button>
                          </th>
                          <th>
                            <button type="button" onClick={() => setSort('followUpDate')}>
                              FOLLOW-UP
                            </button>
                          </th>
                          <th>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((a) => {
                          const postingHref = safeUrl(a.postingUrl);
                          return (
                            <tr key={a.id}>
                              <td>
                                <button
                                  type="button"
                                  className="company-cell"
                                  onClick={() => setEditor({ record: a })}
                                >
                                  <span className="company-avatar" aria-hidden="true">
                                    {a.company.slice(0, 2).toUpperCase()}
                                  </span>
                                  <span>
                                    <strong>{a.company}</strong>
                                    <small>{a.jobTitle}</small>
                                  </span>
                                </button>
                              </td>
                              <td>
                                <Badge status={a.status} />
                              </td>
                              <td className="muted location-cell">{a.location || '—'}</td>
                              <td className="date-cell">{formatDate(a.applicationDate)}</td>
                              <td className="date-cell">
                                {a.followUpDate ? (
                                  <span
                                    className={
                                      today &&
                                      daysBetween(today, a.followUpDate) < 0 &&
                                      !['Rejected', 'Withdrawn'].includes(a.status)
                                        ? 'overdue-text'
                                        : ''
                                    }
                                  >
                                    {formatDate(a.followUpDate)}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td>
                                <div className="row-actions">
                                  {postingHref && (
                                    <a
                                      className="icon-button"
                                      href={postingHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open job posting"
                                      aria-label={`Open job posting for ${a.company}`}
                                    >
                                      <ExternalLink size={15} aria-hidden="true" />
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    className="icon-button"
                                    onClick={() => setEditor({ record: a })}
                                    title="Edit application"
                                    aria-label={`Edit ${a.company}`}
                                  >
                                    <ArrowUpRight size={17} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-button delete-hover"
                                    onClick={() => setDeleting(a)}
                                    title="Delete application"
                                    aria-label={`Delete ${a.company}`}
                                  >
                                    <Trash2 size={15} aria-hidden="true" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="mobile-cards">
                    {filtered.map((a) => (
                      <article className="application-card" key={a.id}>
                        <div className="mobile-card-top">
                          <button
                            type="button"
                            className="company-cell"
                            onClick={() => setEditor({ record: a })}
                          >
                            <span className="company-avatar" aria-hidden="true">
                              {a.company.slice(0, 2).toUpperCase()}
                            </span>
                            <span>
                              <strong>{a.company}</strong>
                              <small>{a.jobTitle}</small>
                            </span>
                          </button>
                          <button
                            type="button"
                            className="icon-button delete-hover"
                            aria-label={`Delete ${a.company}`}
                            onClick={() => setDeleting(a)}
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                        <div className="mobile-card-bottom">
                          <Badge status={a.status} />
                          <span>{a.location || 'Location not added'}</span>
                        </div>
                        {a.followUpDate && (
                          <div className="mobile-date">
                            <CalendarDays size={14} aria-hidden="true" />
                            Follow up {formatDate(a.followUpDate)}
                          </div>
                        )}
                        <button
                          type="button"
                          className="mobile-open"
                          onClick={() => setEditor({ record: a })}
                        >
                          View application
                          <ArrowUpRight size={15} aria-hidden="true" />
                        </button>
                      </article>
                    ))}
                  </div>
                  <div className="table-footer">
                    <span>
                      {filtered.length} of {apps.length} applications
                    </span>
                    <span>Details stay exactly as you enter them.</span>
                  </div>
                </>
              )}
            </section>
          )}

          {view === 'followups' && (
            <section className="panel">
              <div className="section-heading">
                <div className="section-title">
                  <h2>Deadlines & follow-ups</h2>
                  <span className="count-chip">{allReminders.length}</span>
                </div>
                <button type="button" className="text-button" onClick={() => setSettings(true)}>
                  {snapshot.warningDays}-day warning
                  <Settings2 size={15} aria-hidden="true" />
                </button>
              </div>
              {allReminders.length ? (
                allReminders.map(alertCard)
              ) : (
                <div className="empty-state">
                  <span className="empty-icon" aria-hidden="true">
                    <CalendarDays size={30} />
                  </span>
                  <h3>A clear view of what’s next.</h3>
                  <p>Add a deadline or follow-up date to an application to see it here.</p>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => navigate('applications')}
                  >
                    View applications
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
              )}
            </section>
          )}

          {view === 'activity' && (
            <section className="panel">
              <div className="section-heading">
                <div className="section-title">
                  <h2>Activity timeline</h2>
                  <span className="count-chip">{history.length}</span>
                </div>
                <span className="muted small-text">Most recent first</span>
              </div>
              {history.length ? (
                <div className="activity-list">
                  {history.map((e) => (
                    <div className="activity-row" key={`${e.app.id}-${e.id}`}>
                      <span
                        className={`activity-dot ${e.type === 'followed_up' ? 'green' : ''}`}
                        aria-hidden="true"
                      >
                        {e.type === 'created' ? (
                          <Plus size={14} />
                        ) : e.type === 'followed_up' ? (
                          <Check size={14} />
                        ) : (
                          <ArrowRight size={14} />
                        )}
                      </span>
                      <div>
                        <button
                          type="button"
                          className="text-button strong"
                          onClick={() => setEditor({ record: e.app })}
                        >
                          {e.app.company} · {e.app.jobTitle}
                        </button>
                        <p>{e.detail}</p>
                      </div>
                      <time dateTime={e.timestamp}>
                        {new Date(e.timestamp).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        })}
                      </time>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">
                  <span className="empty-icon" aria-hidden="true">
                    <History size={30} />
                  </span>
                  <h3>Every step counts.</h3>
                  <p>
                    New applications, status changes, and completed follow-ups appear here
                    automatically.
                  </p>
                </div>
              )}
            </section>
          )}

          <footer className="page-footer">
            <span>
              <span className="tiny-line" aria-hidden="true" /> RolePilot
            </span>
            <span>
              Built by Jason Edwards
              <span className="dot-divider" aria-hidden="true">
                ·
              </span>{' '}
              Keep moving forward.
            </span>
          </footer>
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Mobile navigation">
        {nav.map((n) => (
          <button
            type="button"
            key={n.id}
            aria-current={view === n.id ? 'page' : undefined}
            className={view === n.id ? 'selected' : ''}
            onClick={() => navigate(n.id)}
          >
            <n.icon size={20} aria-hidden="true" />
            <span>{n.label}</span>
          </button>
        ))}
      </nav>

      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        aria-label="Import CSV file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = '';
        }}
      />

      {editor && (
        <Editor
          key={editor.record?.id || 'new'}
          record={editor.record}
          focus={editor.focus}
          store={store}
          onClose={() => setEditor(null)}
          onOpen={(a) => setEditor({ record: a })}
          onSaved={async () => {
            setEditor(null);
            await refresh(true);
            setToast({
              text: editor.record
                ? 'Application updated.'
                : 'Application added. Your next step is on the board.',
            });
          }}
        />
      )}

      {deleting && (
        <Modal
          title="Delete this application?"
          subtitle={`${deleting.company} · ${deleting.jobTitle}`}
          onClose={() => !busy && setDeleting(null)}
        >
          <p className="modal-copy">
            This removes the application and its activity history. Export a backup first if you want
            to keep a copy.
          </p>
          <div className="modal-footer">
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger-button"
              disabled={busy}
              onClick={() => void remove()}
            >
              {busy ? 'Deleting…' : 'Delete application'}
            </button>
          </div>
        </Modal>
      )}

      {settings && (
        <Settings
          warningDays={snapshot.warningDays}
          mode={store.mode}
          onClose={() => setSettings(false)}
          onStorage={onStorage}
          onSave={async (d) => {
            await store.preferences(d);
            await refresh(true);
            setSettings(false);
            setToast({ text: 'Settings saved.' });
          }}
        />
      )}

      {imports && (
        <Modal
          title="Review your import"
          subtitle="Choose what to keep. Existing applications are never overwritten without your choice."
          onClose={() => !importBusy && setImports(null)}
          wide
        >
          <div className="import-summary">
            <FileSpreadsheet size={20} aria-hidden="true" />
            <span>
              {imports.length} rows ·{' '}
              {imports.filter((r) => r.record && r.decision !== 'skip' && !r.done).length} selected
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() => saveFile('applications-template.csv', `${CSV_COLUMNS.join(',')}\r\n`)}
            >
              Download template
            </button>
          </div>
          <div className="import-list">
            {imports.map((r, i) => (
              <div key={r.index} className={`import-row ${r.error ? 'has-error' : ''}`}>
                <span className="import-index">{r.index}</span>
                <div className="import-details">
                  <strong>
                    {r.record ? `${r.record.company} · ${r.record.jobTitle}` : 'Invalid row'}
                  </strong>
                  {r.warnings.map((w, j) => (
                    <p key={j}>{w}</p>
                  ))}
                  {r.error && <p className="red-text">{r.error}</p>}
                  {r.done && <p className="green-text">Imported successfully</p>}
                </div>
                {r.record && !r.done && (
                  <select
                    aria-label={`Action for row ${r.index}`}
                    disabled={importBusy}
                    value={r.decision}
                    onChange={(e) => {
                      const decision = e.target.value as ImportRow['decision'];
                      setImports((prev) =>
                        prev ? prev.map((item, idx) => (idx === i ? { ...item, decision } : item)) : prev,
                      );
                    }}
                  >
                    <option value="skip">Skip</option>
                    {!apps.some((a) => a.id === r.record!.id) &&
                      !r.warnings.some((w) => w.startsWith('ID is repeated')) && (
                        <option value="add">{r.warnings.length ? 'Add anyway' : 'Add'}</option>
                      )}
                    {apps.some((a) => a.id === r.record!.id) &&
                      !r.warnings.some((w) => w.startsWith('ID is repeated')) && (
                        <option value="update">Update existing</option>
                      )}
                    <option value="copy">Save as new copy</option>
                  </select>
                )}
                {r.done && <Check size={18} aria-hidden="true" />}
              </div>
            ))}
          </div>
          <p className="import-note">
            Updating restores the CSV fields and preserves existing history. Matching event IDs are
            included once. Invalid rows are skipped.
          </p>
          <div className="modal-footer">
            <button
              type="button"
              className="secondary-button"
              disabled={importBusy}
              onClick={() => setImports(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={
                importBusy || !imports.some((r) => r.record && !r.done && r.decision !== 'skip')
              }
              onClick={() => void commitImport()}
            >
              {importBusy ? 'Importing…' : 'Import selected'}
            </button>
          </div>
        </Modal>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <Check size={18} aria-hidden="true" />
          <span>{toast.text}</span>
          {toast.action && (
            <button
              type="button"
              onClick={() => {
                toast.action?.();
                setToast(null);
              }}
            >
              {toast.label}
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

function Editor({
  record,
  focus,
  store,
  onClose,
  onSaved,
  onOpen,
}: {
  record: Application | null;
  focus?: string;
  store: Store;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onOpen: (a: Application) => void;
}) {
  const [draft, setDraft] = useState<Draft>(record ? { ...record } : { ...EMPTY_DRAFT });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [matches, setMatches] = useState<Application[]>([]);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!focus || !Object.prototype.hasOwnProperty.call(EMPTY_DRAFT, focus)) return;
    const timer = setTimeout(() => {
      form.current?.querySelector<HTMLInputElement>(`[name="${focus}"]`)?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [focus]);

  function change(key: keyof Draft, value: string) {
    setDraft((d) => ({ ...d, [key]: value }));
    setMatches([]);
    setError('');
  }

  async function save(allowDuplicate = false) {
    setSaving(true);
    setError('');
    try {
      const clean = validateDraft(
        form.current ? { ...draft, ...Object.fromEntries(new FormData(form.current)) } : draft,
      );
      setDraft(clean);
      await store.mutate({
        action: 'save',
        draft: clean,
        id: record?.id,
        revision: record?.revision,
        allowDuplicate,
      });
      await onSaved();
    } catch (e) {
      if (e instanceof AppError && e.code === 'DUPLICATE') setMatches(e.matches || []);
      else setError(message(e));
    } finally {
      setSaving(false);
    }
  }

  const input = (key: keyof Draft, label: string, placeholder = '', type = 'text') => (
    <label className={`form-field ${key === 'notes' ? 'full' : ''}`} key={key}>
      <span>
        {label}
        {['company', 'jobTitle'].includes(key) && <em aria-hidden="true">*</em>}
      </span>
      {key === 'notes' ? (
        <textarea
          name={key}
          rows={4}
          value={draft[key]}
          placeholder={placeholder}
          onChange={(e) => change(key, e.target.value)}
          maxLength={20000}
        />
      ) : (
        <input
          name={key}
          type={type}
          value={draft[key]}
          placeholder={placeholder}
          onChange={(e) => change(key, e.target.value)}
          onInput={(e) => {
            if (type === 'date') change(key, e.currentTarget.value);
          }}
          required={['company', 'jobTitle'].includes(key)}
          maxLength={key === 'postingUrl' ? 3000 : 500}
        />
      )}
    </label>
  );

  return (
    <Modal
      title={record ? 'Application details' : 'A new opportunity'}
      subtitle={
        record
          ? 'Make your next step clear. Your changes are saved when you click below.'
          : 'Start with a company and role. Fill in the rest when you know it.'
      }
      onClose={() => !saving && onClose()}
    >
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="form-grid">
          {input('company', 'Company', 'Company name')}
          {input('jobTitle', 'Job title', 'Role you’re interested in')}
          <label className="form-field">
            <span>
              Status <em aria-hidden="true">*</em>
            </span>
            <select
              name="status"
              value={draft.status}
              onChange={(e) => change('status', e.target.value)}
            >
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {input('location', 'Location', 'Remote, hybrid, or city')}
          {input('postingUrl', 'Posting URL', 'https://…', 'url')}
          {input('salaryRange', 'Salary range', '$110,000–$130,000 / year')}
          {input('applicationDate', 'Application date', '', 'date')}
          {input('deadline', 'Application deadline', '', 'date')}
          {input('followUpDate', 'Follow-up date', '', 'date')}
          <div className="form-hint">
            <CalendarDays size={17} aria-hidden="true" />
            <p>Dates are optional. Unknown details stay blank.</p>
          </div>
          {input('notes', 'Notes', 'Contacts, interview details, links, or your next step…')}
        </div>

        {draft.status === 'Applied' &&
          record?.status !== 'Applied' &&
          !draft.applicationDate && (
            <p className="inline-note">
              Already applied? You can enter the application date above or leave it blank.
            </p>
          )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        {matches.length > 0 && (
          <div className="duplicate-warning">
            <strong>Possible duplicate found</strong>
            <p>You may already be tracking this role. Review it or save another entry.</p>
            {matches.map((a) => (
              <button
                className="duplicate-match"
                key={a.id}
                type="button"
                onClick={() => onOpen(a)}
              >
                <span>
                  {a.company}
                  <small>
                    {a.jobTitle} · {duplicateReason(draft, a)}
                  </small>
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </button>
            ))}
            <div className="duplicate-actions">
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setMatches([]);
                  onClose();
                }}
              >
                Skip new entry
              </button>
              <button
                type="button"
                className="secondary-button small"
                disabled={saving}
                onClick={() => void save(true)}
              >
                Save anyway
              </button>
            </div>
          </div>
        )}

        {record && (
          <details className="record-history">
            <summary>
              <History size={16} aria-hidden="true" />
              Activity history <span>{record.activityHistory.length}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <div>
              {record.activityHistory.length ? (
                [...record.activityHistory].reverse().map((e) => (
                  <div className="history-entry" key={e.id}>
                    <span className="history-point" aria-hidden="true" />
                    <div>
                      <strong>{e.detail}</strong>
                      <time dateTime={e.timestamp}>{new Date(e.timestamp).toLocaleString()}</time>
                    </div>
                  </div>
                ))
              ) : (
                <p className="muted">No history was supplied with this imported record.</p>
              )}
            </div>
          </details>
        )}

        <div className="modal-footer">
          <button
            className="secondary-button"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="primary-button"
            type="submit"
            disabled={saving || matches.length > 0}
          >
            {saving ? 'Saving…' : record ? 'Save changes' : 'Add application'}
            {!saving && <ArrowRight size={16} aria-hidden="true" />}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Settings({
  warningDays,
  mode,
  onClose,
  onSave,
  onStorage,
}: {
  warningDays: number;
  mode: string;
  onClose: () => void;
  onSave: (d: number) => Promise<void>;
  onStorage?: () => void;
}) {
  const [daysInput, setDaysInput] = useState(String(warningDays));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return (
    <Modal
      title="Workspace settings"
      subtitle="Make your reminders work for you."
      onClose={() => !busy && onClose()}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError('');
          const parsed = daysInput.trim() === '' ? NaN : Number(daysInput);
          try {
            const validDays = validateWarningDays(parsed);
            setBusy(true);
            await onSave(validDays);
          } catch (err) {
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="form-field">
          <span>Warn me this many days in advance</span>
          <input
            type="number"
            min={0}
            max={30}
            step={1}
            required
            value={daysInput}
            onChange={(e) => {
              setDaysInput(e.target.value);
              setError('');
            }}
          />
        </label>
        <p className="modal-copy">
          Reminders appear inside the app. Rejected and withdrawn applications stay in your records,
          with their alerts hidden. Offer follow-ups stay active.
        </p>
        <div className="storage-info">
          <ShieldCheck size={22} aria-hidden="true" />
          <div>
            <strong>
              {mode === 'cloud' ? 'Private cloud workspace' : 'Local browser storage'}
            </strong>
            <p>
              {mode === 'cloud'
                ? 'Saved applications are scoped to your signed-in account. This app checks for updates every 10 seconds.'
                : 'This workspace stays on this device and browser. Export a CSV before clearing browser data.'}
            </p>
          </div>
        </div>
        {onStorage && (
          <button type="button" className="text-button" onClick={onStorage}>
            {mode === 'local' ? 'Cloud connection options' : 'Change workspace'}
            <ArrowUpRight size={16} aria-hidden="true" />
          </button>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-footer">
          <button
            className="secondary-button"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button type="submit" className="primary-button" disabled={busy}>
            {busy ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
