// DynaSpend. Flow: intro (start, odometer, ALLOCATED stamp) over a page that is already loading its data.
// ?intro=0 opens the app directly; prefers-reduced-motion skips the intro.
import React, { useCallback, useMemo, useState } from "react";
import { installFonts } from "./brand/fonts";
import { BrandLogo } from "./brand/BrandLogo";
import { DollarMark } from "./ui/charts";
import { loadLandscape, loadPeriod, loadTotals } from "./data/load";
import { DEFAULT_PERIOD, PERIODS, periodWindow, previousWindow } from "./data/period";
import { clearQueryCache, runDql } from "./data/runner";
import { loadEnrichmentRules } from "./data/settingsApi";
import { rateCardStore, settingsStore } from "./data/stateClient";
import { applyCard, priceBasis, priceNote, type ActiveCard } from "./data/rateApply";
import { setPriceNote } from "./data/export";
import { RateCardPage } from "./pages/RateCardPage";
import { getCurrentUserDetails } from "@dynatrace-sdk/app-environment";
import type { Settings } from "./data/settings";
import type { PeriodRaw } from "./data/load";
import type { HostInfo } from "./data/allocation";
import { useLoad } from "./data/useLoad";
import { buildView, termWindow } from "./data/view";
import { EMPTY_FILTER, applySpendFilter, filterOptions, type SpendFilter } from "./data/filter";
import { spendDelta } from "./data/delta";
import { fmtDate, fmtDateTime, fmtInt } from "./data/format";
import { NEED_SCOPES } from "./data/errors";
import { Intro } from "./intro/Intro";
import { getMuted } from "./sound/mute";
import { Synth } from "./sound/synth";
import { CommitMeter } from "./ui/CommitMeter";
import { Segmented } from "./ui/Toggle";
import { FilterBar } from "./ui/FilterBar";
import { Groups } from "./pages/Groups";
import { Overview } from "./pages/Overview";
import { Entities } from "./pages/Entities";
import { SettingsPage } from "./pages/SettingsPage";
import { Setup } from "./pages/Setup";
import { AllowlistBanner } from "./pages/AllowlistBanner";
import type { Ctx, GroupSel, Target } from "./pages/types";
import "./styles/app.css";

installFonts();

type Tab = "overview" | "costcenters" | "products" | "entities" | "ratecard" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" }, { id: "costcenters", label: "Cost centers" }, { id: "products", label: "Products" }, { id: "entities", label: "Entities" }, { id: "ratecard", label: "Rate card" }, { id: "settings", label: "Settings" },
];
const synth = new Synth();

const introDisabled = (): boolean => { try { return new URLSearchParams(window.location.search).get("intro") === "0"; } catch { return false; } };

export function App() {
  const [now, setNow] = useState(() => new Date());
  const [gen, setGen] = useState(0);
  const [periodId, setPeriodId] = useState(DEFAULT_PERIOD);
  const [tab, setTab] = useState<Tab>("overview");
  const [introOpen, setIntroOpen] = useState(true);
  const [introRun, setIntroRun] = useState(0);
  const [muted, setMutedState] = useState(getMuted);
  const [dimensionId, setDimensionId] = useState("costcenter");
  const [split, setSplit] = useState(false);
  const [target, select] = useState<Target | null>(null);
  const [group, setGroup] = useState<GroupSel | null>(null);
  const [saved, setSaved] = useState<{ settings: Settings; where: string } | null>(null);
  const [setupSkipped, setSetupSkipped] = useState(false);
  const [filter, setFilter] = useState<SpendFilter>(EMPTY_FILTER);

  const settingsLoad = useLoad("settings", () => settingsStore.load());
  const settingsNow = saved ?? (settingsLoad.status === "ready" ? settingsLoad.data : null);
  const rawSettings = settingsNow?.settings ?? null;
  const cardLoad = useLoad("ratecard", () => rateCardStore.load());
  const [cardSaved, setCardSaved] = useState<{ active: ActiveCard | null; where: string } | null>(null);
  const cardNow = useMemo(() => cardSaved ?? (cardLoad.status === "ready" ? cardLoad.data : cardLoad.status === "error" ? { active: null, where: "none" } : null), [cardSaved, cardLoad]);
  const activeCard = cardNow?.active ?? null;

  const landscape = useLoad(`landscape:${gen}`, () => loadLandscape(runDql));
  const rulesLoad = useLoad(`rules:${gen}`, loadEnrichmentRules);
  const land = landscape.status === "ready" ? landscape.data : null;
  const earliest = useMemo(() => (land?.discovery.firstEvent ? new Date(land.discovery.firstEvent) : null), [land]);
  const seen = useMemo(() => land?.discovery.eventTypes ?? [], [land]);
  // The settings every page and every calculation reads: the saved settings with the rate card applied. Held back until the card has loaded.
  const settings = useMemo(() => (rawSettings && cardNow ? applyCard(rawSettings, activeCard, seen, now) : null), [rawSettings, cardNow, activeCard, seen, now]);
  setPriceNote(settings ? priceNote(settings) : null);

  const win = useMemo(() => (land ? periodWindow(periodId, now, earliest) : null), [land, periodId, now, earliest]);
  const period = useLoad(win && !win.empty ? `period:${win.from}|${win.to}` : null, () => loadPeriod(runDql, win!));
  const prevWin = useMemo(() => (win && !win.empty ? previousWindow(win, earliest) : null), [win, earliest]);
  const prevPeriod = useLoad(prevWin && !prevWin.empty ? `prev:${prevWin.from}|${prevWin.to}` : null, () => loadPeriod(runDql, prevWin!));
  const weekWin = useMemo(() => (land ? periodWindow("1w", now, earliest) : null), [land, now, earliest]);
  const week = useLoad(weekWin && !weekWin.empty ? `week:${weekWin.from}|${weekWin.to}` : null, () => loadTotals(runDql, weekWin!));
  const tw = useMemo(() => (land && settings ? termWindow(settings.termStart, now, earliest) : null), [land, settings, now, earliest]);
  const term = useLoad(tw ? `term:${tw.from}|${tw.to}` : null, () => loadTotals(runDql, tw!));

  const rules = rulesLoad.status === "ready" ? rulesLoad.data : [];
  const viewInput = (p: PeriodRaw, viewHosts: ReadonlyMap<string, HostInfo>, w = win!) => ({
    win: w, period: p, hosts: viewHosts, k8sClusters: land!.k8sClusters, rules, settings: settings!, dimensionId, proportionalShared: split,
    week: week.status === "ready" ? week.data : null, weekDays: weekWin?.days ?? 0, term: term.status === "ready" ? term.data : null,
    dataStart: land!.discovery.firstEvent, now,
  });
  const sourceView = useMemo(() => {
    if (!land || !win || !settings || period.status !== "ready") return null;
    return buildView(viewInput(period.data, land.hosts));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, win, settings, period, week, term, rulesLoad, dimensionId, split, weekWin, now]);
  const view = useMemo(() => {
    if (!land || !win || !settings || period.status !== "ready") return null;
    const filtered = applySpendFilter(period.data, land.hosts, filter);
    return buildView(viewInput(filtered.period, filtered.hosts));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, win, settings, period, week, term, rulesLoad, dimensionId, split, weekWin, now, filter]);
  const prevView = useMemo(() => {
    if (!land || !prevWin || !settings || prevPeriod.status !== "ready" || prevWin.empty) return null;
    const filtered = applySpendFilter(prevPeriod.data, land.hosts, filter);
    return buildView(viewInput(filtered.period, filtered.hosts, prevWin));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [land, prevWin, settings, prevPeriod, rulesLoad, dimensionId, split, now, filter]);
  const changes = useMemo(() => {
    if (!view || !land) return { movers: [], appeared: [], disappeared: [], untagged: [...(land?.hosts.values() ?? [])].filter((h) => !h.costcenter && !h.tags["dt.cost.costcenter"]) };
    return spendDelta(view.costCenters, prevView?.costCenters ?? null, view.hostCosts, prevView?.hostCosts ?? null, land.hosts.values());
  }, [view, prevView, land]);
  const options = useMemo(() => {
    const hosts = land ? land.hosts.values() : [];
    return filterOptions(hosts, sourceView?.costCenters.rows.map((r) => r.label) ?? [], sourceView?.products.rows.map((r) => r.label) ?? [], sourceView?.capabilities.map((c) => c.capability) ?? []);
  }, [land, sourceView]);

  // First run: nothing saved yet (and the user has not answered the setup step in this session).
  const firstRun = settingsLoad.status === "ready" && settingsLoad.data.where === "defaults" && !saved && !setupSkipped && !activeCard;
  const exampleSave = useCallback(() => {
    if (!rawSettings) return;
    setSetupSkipped(true);
    const ex = { ...rawSettings, example: true, setupDone: true };
    settingsStore.save(ex).then((where) => setSaved({ settings: ex, where }), () => { /* not saved: the prompt stays closed for this session */ });
  }, [rawSettings]);
  const userName = useMemo(() => { try { const u = getCurrentUserDetails(); return u.name || u.email || "unknown"; } catch { return "unknown"; } }, []);
  const applyRateCard = useCallback(async (a: ActiveCard) => {
    const where = await rateCardStore.save(a);
    setCardSaved({ active: a, where });
    return where;
  }, []);
  const removeRateCard = useCallback(async () => {
    const where = await rateCardStore.remove();
    setCardSaved({ active: null, where: "none" });
    return where;
  }, []);
  const refresh = useCallback(() => { clearQueryCache(); select(null); setGroup(null); setNow(new Date()); setGen((g) => g + 1); }, []);
  const saveSettings = useCallback(async (s: Settings) => {
    const where = await settingsStore.save(s);
    setSaved({ settings: s, where });
    return where;
  }, []);
  const setMuted = useCallback((m: boolean) => { synth.setMuted(m); setMutedState(m); }, []);

  const periodLabel = (PERIODS.find((p) => p.id === periodId) ?? PERIODS[2]).label;
  const ctx: Ctx | null = view && land && win && settings && period.status === "ready" ? {
    view, win, settings, hosts: land.hosts, clusterIds: land.clusterIds, rules, period: period.data,
    dimensionId, setDimensionId, split, setSplit, target, select, group, setGroup,
    filter, setFilter, changes, periodLabel,
  } : null;

  const loadError = landscape.status === "error" ? landscape.error : period.status === "error" ? period.error : null;
  const noBilling = land !== null && land.discovery.eventTypes.length === 0;
  const permissionFailure = loadError !== null && /Missing permission/.test(loadError);

  return (
    <div className="cb-app">
      {introOpen && (
        <Intro key={introRun} total={view ? view.total : null} currency={settings?.currency ?? "USD"} periodLabel={periodLabel} basis={settings ? priceBasis(settings) : "list price estimate"}
          error={loadError} synth={synth} disabled={introRun === 0 && introDisabled()} muted={muted} onMute={setMuted} onDone={() => setIntroOpen(false)} />
      )}
      <header className="cb-header">
        <div className="cb-brand">
          <DollarMark size={34} />
          <div>
            <h1><b>DynaSpend</b></h1>
            <small>Dynatrace Platform Subscription spend</small>
          </div>
          <span className="cb-dt"><BrandLogo height={18} /></span>
        </div>
        <nav className="cb-tabs" role="tablist" aria-label="Pages">
          {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-on" : undefined} onClick={(e) => { select(null); setGroup(null); setTab(t.id); e.currentTarget.scrollIntoView?.({ inline: "nearest", block: "nearest" }); }} data-testid={`tab-${t.id}`}>{t.label}</button>)}
        </nav>
        <div className="cb-header-tools">
          <button type="button" className="cb-btn" onClick={refresh} data-testid="refresh">Refresh</button>
          <button type="button" className="cb-btn" aria-pressed={muted} onClick={() => setMuted(!muted)} data-testid="mute">{muted ? "Sound off" : "Sound on"}</button>
          <button type="button" className="cb-btn" onClick={() => { setIntroRun((r) => r + 1); setIntroOpen(true); }} data-testid="replay">Replay intro</button>
        </div>
      </header>
      <div className="cb-bar-sub">
        <div className="cb-discovery" data-testid="discovery" aria-live="polite">
          {land && win ? (
            <>
              <span>Discovered {land.discovery.eventTypes.length} billing event types, {land.hosts.size} hosts, {land.k8sClusters} K8s clusters{ctx ? `, ${ctx.view.appCosts.length} RUM apps` : ""}. Data since {land.discovery.firstEvent ? fmtDate(land.discovery.firstEvent) : "n/a"}.</span>
              <span>Window {fmtDateTime(win.from)} to {fmtDateTime(win.to)}, {win.days.toFixed(win.days < 10 ? 1 : 0)} days{period.status === "ready" ? `, ${period.data.windows} ingest window${period.data.windows === 1 ? "" : "s"} of 14 days or less` : ""}. Billing events arrive up to about 80 minutes late; Metrics up to 4 hours.</span>
              {win.clamped && <span className="cb-clamp" data-testid="clamp">Starts at the first billing event on this tenant ({fmtDate(win.from)}). You asked for {win.period.label}, which begins {fmtDate(win.requestedFrom)}.</span>}
            </>
          ) : <span>{landscape.status === "error" ? "Discovery failed." : "Discovering what this tenant bills…"}</span>}
        </div>
        <Segmented label="Period" choices={PERIODS.map((p) => ({ id: p.id, label: p.label }))} value={periodId} onChange={(v) => { setPeriodId(v); select(null); }} testId="period" />
      </div>
      <FilterBar filter={filter} options={options} onChange={setFilter} />
      <main className="cb-main">
        {firstRun && rawSettings && <Setup initial={rawSettings} onSave={saveSettings} onUseExample={exampleSave} />}
        {loadError && (
          <section className="cb-access" role="alert" data-testid="load-error">
            <h2>{permissionFailure ? "Permission missing" : "Could not load billing data"}</h2>
            <p>{loadError}</p>
            {permissionFailure && <p className="cb-muted">Billing usage events are read with the scopes {NEED_SCOPES.billing.join(" and ")}. Deploy the app with the scopes in app.config.json, and make sure your user has an IAM policy that lets it read billing usage events.</p>}
          </section>
        )}
        {noBilling && !loadError && <section className="cb-access" role="status" data-testid="no-billing"><h2>No billing usage events found</h2><p>This environment returned no BILLING_USAGE_EVENT records in the last year. Either it is not on a Dynatrace Platform Subscription, or your user is not allowed to read them (scope {NEED_SCOPES.billing[0]} plus an IAM policy for billing events).</p></section>}
        {land?.warnings.map((w) => <p key={w} className="cb-warn" role="status" data-testid="landscape-warning">{w}</p>)}
        {ctx?.view.warnings.map((w) => <p key={w} className="cb-warn" role="status">{w} It is left out of the totals, not counted as zero.</p>)}
        {tab === "ratecard" ? (
          cardNow ? <RateCardPage active={activeCard} where={cardNow.where === "none" ? "app state" : cardNow.where} effective={settings} seen={seen} appliedBy={userName} onApply={applyRateCard} onRemove={removeRateCard} /> : <p className="cb-muted">Loading the rate card…</p>
        ) : tab === "settings" ? (
          rawSettings && settingsNow ? <SettingsPage key={JSON.stringify(rawSettings)} settings={rawSettings} where={settingsNow.where} onSave={saveSettings} cardActive={activeCard ? activeCard.card.customer : null} /> : <p className="cb-muted">Loading settings…</p>
        ) : !ctx && !loadError ? (
          <p className="cb-muted" data-testid="loading">Planning and running queries for {periodLabel}…</p>
        ) : ctx && (
          <>
            {tab === "overview" && (
              <Overview ctx={ctx} periodLabel={periodLabel} meter={<CommitMeter forecast={ctx.view.forecast} settings={ctx.settings} loading={term.status === "loading"} onSettings={() => setTab("settings")} />}
                allow={<AllowlistBanner need={ctx.view.allowlist} currency={ctx.settings.currency} />}
                onOpenGroup={(kind) => { select(null); setGroup(null); setTab(kind === "costcenter" ? "costcenters" : "products"); }} />
            )}
            {tab === "costcenters" && <Groups ctx={ctx} kind="costcenter" />}
            {tab === "products" && <Groups ctx={ctx} kind="product" />}
            {tab === "entities" && <Entities ctx={ctx} />}
            <p className="cb-foot" data-testid="foot">{settings?.rateInfo ? `Dollar amounts use the contract rate card from ${settings.rateInfo.customer} (${settings.rateInfo.source}) where a rate is mapped, and the public list price, flagged, where it is not. Not an invoice.` : "Dollar amounts are list price estimates from the public Dynatrace rate card, not your contract and not an invoice."} Usage in native units is measured from billing usage events. Total {fmtInt(ctx.view.capabilities.length)} capabilities in this window.</p>
          </>
        )}
      </main>
    </div>
  );
}
