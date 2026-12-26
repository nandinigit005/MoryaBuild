import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BrainCircuit,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Clock3,
  Coins,
  Download,
  FileText,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  analyzeProjects,
  AiChatMessage,
  AiMaterialForecast,
  AiPredictionHistory,
  AiProjectAnalysis,
  AiProjectReport,
  askConstructionAssistant,
  fetchAiHistory,
  generateAiProjectReport,
} from '../../services/aiApi';
import { formatFullINR } from '../../services/storage';

type AnalysisData = Awaited<ReturnType<typeof analyzeProjects>>;
type ChatMessage = { role: 'assistant' | 'user'; content: string };

const riskStyles: Record<string, string> = {
  LOW: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  MEDIUM: 'bg-amber-50 text-amber-800 border-amber-200',
  HIGH: 'bg-rose-50 text-rose-700 border-rose-200',
  UNKNOWN: 'bg-slate-100 text-slate-600 border-slate-200',
  UNAVAILABLE: 'bg-slate-100 text-slate-600 border-slate-200',
};

const dateLabel = (value: string) => new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
}).format(new Date(`${value.slice(0, 10)}T00:00:00`));

const money = (value: number | null) => value === null
  ? 'N/A'
  : formatFullINR(Number.isFinite(value) ? value : 0);

const MetricCard: React.FC<{
  label: string;
  value: string;
  note: string;
  icon: React.ElementType;
  tone: string;
}> = ({ label, value, note, icon: Icon, tone }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="mt-2 text-xl font-extrabold tracking-tight text-slate-950">{value}</p>
        <p className="mt-1 text-xs text-slate-500">{note}</p>
      </div>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
        <Icon className="h-5 w-5" />
      </span>
    </div>
  </div>
);

const RiskBadge: React.FC<{ tier: string | null }> = ({ tier }) => (
  <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${riskStyles[tier ?? 'UNAVAILABLE'] || riskStyles.LOW}`}>
    {tier === null ? 'Not scored' : tier === 'UNKNOWN' ? 'Stock unknown' : `${tier} risk`}
  </span>
);

const SectionTitle: React.FC<{
  icon: React.ElementType;
  title: string;
  subtitle: string;
  color?: string;
}> = ({ icon: Icon, title, subtitle, color = 'text-indigo-600' }) => (
  <div className="mb-4 flex items-start gap-3">
    <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 ${color}`}>
      <Icon className="h-4 w-4" />
    </span>
    <div>
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{subtitle}</p>
    </div>
  </div>
);

export const AIRiskPage: React.FC = () => {
  const [data, setData] = useState<AnalysisData | null>(null);
  const [history, setHistory] = useState<AiPredictionHistory[]>([]);
  const [historyWarning, setHistoryWarning] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'assistant', content: 'Ask about schedule, budget, materials, or project risk. I’ll answer from records you’re permitted to access.' },
  ]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAsking, setIsAsking] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<AiProjectReport | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState('');
  const [error, setError] = useState('');
  const initialLoadStarted = useRef(false);

  const loadData = async () => {
    setIsLoading(true);
    setError('');
    try {
      const response = await analyzeProjects();
      setData(response);
      try {
        const historyResponse = await fetchAiHistory();
        setHistory(historyResponse.predictions);
        setHistoryWarning('');
      } catch (historyError) {
        setHistoryWarning(historyError instanceof Error ? historyError.message : 'Unable to load saved analysis history.');
      }
      setSelectedProjectId((current) =>
        response.projects.some((project) => project.project.id === current)
          ? current
          : response.projects[0]?.project.id ?? '');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load AI analysis.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void loadData();
  }, []);

  useEffect(() => {
    setMessages([{
      role: 'assistant',
      content: 'Ask about schedule, budget, materials, or project risk. I’ll answer from records you’re permitted to access.',
    }]);
    setGeneratedReport(null);
    setReportError('');
  }, [selectedProjectId]);

  const project = useMemo<AiProjectAnalysis | undefined>(
    () => data?.projects.find((analysis) => analysis.project.id === selectedProjectId) ?? data?.projects[0],
    [data, selectedProjectId],
  );

  const projectMaterials = useMemo<AiMaterialForecast[]>(
    () => data?.materialsForecast.filter((material) => material.projectId === project?.project.id) ?? [],
    [data, project],
  );

  const highRiskCount = data?.projects.filter((item) => item.risk.tier === 'HIGH').length ?? 0;
  const overdueCount = data?.projects.reduce((sum, item) => sum + item.scheduleForecast.overdueMilestones.length, 0) ?? 0;
  const materialRiskCount = data?.materialsForecast.filter((material) => material.risk === 'HIGH').length ?? 0;

  const sendQuestion = async (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length < 3 || !project) return;
    const conversation: AiChatMessage[] = messages.slice(-10).map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: 'user', content: trimmed }]);
    setQuestion('');
    setIsAsking(true);
    try {
      const response = await askConstructionAssistant(trimmed, project.project.id, conversation);
      const providerNote = response.provider === 'LOCAL_LLM'
        ? `Local model: ${response.model ?? 'configured model'}`
        : response.warning ?? 'Transparent data-only fallback';
      setMessages((current) => [...current, {
        role: 'assistant',
        content: `${response.answer}\n\nSource: ${response.source}. ${response.analysisMethod}. ${providerNote}`,
      }]);
    } catch (requestError) {
      setMessages((current) => [...current, {
        role: 'assistant',
        content: requestError instanceof Error ? `I couldn’t retrieve that answer: ${requestError.message}` : 'I couldn’t retrieve that answer. Please try again.',
      }]);
    } finally {
      setIsAsking(false);
    }
  };

  const generateReport = async () => {
    if (!project) return;
    setIsGeneratingReport(true);
    setReportError('');
    setGeneratedReport(null);
    try {
      setGeneratedReport(await generateAiProjectReport(project.project.id));
    } catch (requestError) {
      setReportError(requestError instanceof Error ? requestError.message : 'Unable to generate the project report.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const downloadReport = () => {
    if (!generatedReport || !project) return;
    const blob = new Blob([generatedReport.report], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeProjectCode = project.project.projectCode.replace(/[^a-zA-Z0-9._-]/g, '-');
    link.download = `${safeProjectCode}-ai-report.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const submitQuestion = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendQuestion(question);
  };

  const prompts = ['Why is this project delayed?', 'How can I reduce project costs?', 'Which materials are running low?', 'What is the current project risk?'];

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-8">
      <header className="relative overflow-hidden rounded-2xl bg-slate-950 px-5 py-6 text-white shadow-sm sm:px-7">
        <div className="pointer-events-none absolute -right-10 -top-24 h-64 w-64 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute right-40 top-20 h-36 w-36 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-300">
              <BrainCircuit className="h-4 w-4" /> Construction intelligence
            </div>
            <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">AI project insights</h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">
              Understand project risk, forecast costs and demand, and take the next action using your authorized live records.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            {data?.projects.length ? (
              <label className="relative block w-full sm:w-72">
                <span className="sr-only">Select project</span>
                <select
                  value={project?.project.id ?? ''}
                  onChange={(event) => setSelectedProjectId(event.target.value)}
                  className="w-full appearance-none rounded-xl border border-white/15 bg-white/10 py-2.5 pl-3 pr-9 text-sm font-medium text-white outline-none ring-indigo-300 focus:ring-2"
                >
                  {data.projects.map((item) => (
                    <option key={item.project.id} value={item.project.id} className="text-slate-900">
                      {item.project.projectCode} · {item.project.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-slate-300" />
              </label>
            ) : null}
            <button
              type="button"
              onClick={() => void generateReport()}
              disabled={isGeneratingReport || !project}
              className="inline-flex items-center justify-center gap-2 self-start rounded-xl bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:opacity-60 sm:self-end"
            >
              {isGeneratingReport ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              {isGeneratingReport ? 'Generating report...' : 'Generate project report'}
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white transition hover:bg-white/15 disabled:opacity-60 sm:self-end"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh analysis
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="flex-1">{error}</div>
          <button type="button" onClick={() => void loadData()} className="font-bold underline">Retry</button>
        </div>
      )}

      {data?.warnings.map((warning) => (
        <div key={warning} className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-950">
          <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div><strong className="mr-1">Baseline mode:</strong>{warning}</div>
        </div>
      ))}

      {reportError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {reportError}
        </div>
      )}
      {generatedReport && generatedReport.projectId === project?.project.id && (
        <section className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Project AI report</h3>
              <p className="mt-1 text-xs text-slate-500">
                {generatedReport.generatedBy === 'LOCAL_LLM'
                  ? `Generated by local model ${generatedReport.model ?? ''}`
                  : generatedReport.warning ?? 'Generated from a transparent data-backed template'}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={downloadReport} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700">
                <Download className="h-3.5 w-3.5" /> Download .md
              </button>
              <button type="button" onClick={() => setGeneratedReport(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                Close
              </button>
            </div>
          </div>
          <pre className="mt-4 max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">{generatedReport.report}</pre>
        </section>
      )}

      {isLoading && !data ? (
        <div className="flex min-h-72 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
          <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> Loading authorized project analysis...
        </div>
      ) : !data?.projects.length ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-4 text-base font-bold text-slate-800">No project records available</h3>
          <p className="mt-1 text-sm text-slate-500">There are no projects in your current access scope to analyze.</p>
        </div>
      ) : project ? (
        <>
          <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="AI project risk"
              value={`${project.risk.score}/100`}
              note={`${project.risk.tier.toLowerCase()} · ${project.risk.confidence.level.toLowerCase()} data coverage (${project.risk.confidence.coveragePct}%)`}
              icon={BrainCircuit}
              tone={project.risk.tier === 'HIGH' ? 'bg-rose-50 text-rose-600' : 'bg-indigo-50 text-indigo-600'}
            />
            <MetricCard
              label="Budget forecast"
              value={money(project.budgetForecast.projectedFinalCost)}
              note={project.budgetForecast.projectedVariance === null
                ? 'Insufficient expense or progress data'
                : `${project.budgetForecast.projectedVariance >= 0 ? 'Projected overrun' : 'Under budget'} · ${money(Math.abs(project.budgetForecast.projectedVariance))}`}
              icon={Coins}
              tone="bg-emerald-50 text-emerald-600"
            />
            <MetricCard
              label="Delay forecast"
              value={`${project.scheduleForecast.estimatedDelayDays} days`}
              note={`Projected completion ${dateLabel(project.scheduleForecast.predictedCompletionDate)}`}
              icon={CalendarClock}
              tone="bg-amber-50 text-amber-600"
            />
            <MetricCard
              label="Portfolio signals"
              value={`${highRiskCount} high risk`}
              note={`${overdueCount} overdue milestones · ${materialRiskCount} material alerts`}
              icon={ShieldAlert}
              tone="bg-rose-50 text-rose-600"
            />
          </section>

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
              <SectionTitle
                icon={ShieldAlert}
                title={`${project.project.name} · risk assessment`}
                subtitle="Risk scores are derived from approved budgets, progress, milestone dates, attendance, and recorded material use."
                color="text-rose-600"
              />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  { label: 'Overall risk', tier: project.risk.tier, score: project.risk.score, detail: project.risk.reasons[0] },
                  { label: 'Cost risk', tier: project.risk.costTier, score: project.risk.costScore, detail: project.risk.components.find((factor) => factor.key === 'COST')?.explanation },
                  { label: 'Schedule risk', tier: project.risk.scheduleTier, score: project.risk.scheduleScore, detail: project.risk.components.find((factor) => factor.key === 'SCHEDULE')?.explanation },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700">{item.label}</span>
                      <RiskBadge tier={item.tier} />
                    </div>
                    <div className="mt-4 flex items-end justify-between">
                      <span className="text-3xl font-extrabold tracking-tight text-slate-900">{item.score ?? 'N/A'}{item.score !== null && <span className="text-sm font-semibold text-slate-400">/100</span>}</span>
                      <div className="mb-1 h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, Math.max(0, item.score ?? 0))}%` }} />
                      </div>
                    </div>
                    <p className="mt-3 min-h-10 text-[11px] leading-relaxed text-slate-500">{item.detail}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2">
                {project.risk.reasons.map((reason) => (
                  <p key={reason} className="flex gap-2 text-xs leading-relaxed text-slate-600">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" /> {reason}
                  </p>
                ))}
              </div>
              <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-800">Score explanation</p>
                  <p className="text-[10px] text-slate-500">Tiers: LOW {project.risk.thresholds.low} · MEDIUM {project.risk.thresholds.medium} · HIGH {project.risk.thresholds.high}</p>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{project.risk.aggregation.method}; {project.risk.aggregation.includedComponents.join(', ')} included.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {project.risk.components.map((factor) => (
                    <div key={factor.key} className="rounded-lg bg-white p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-slate-700">{factor.key}</span>
                        <span className="text-[10px] font-semibold text-slate-500">
                          {factor.score === null ? 'Not scored' : `${factor.score}/100 · ${factor.tier}`}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] leading-relaxed text-slate-600">{factor.explanation}</p>
                      <p className="mt-1 text-[9px] leading-relaxed text-slate-400">Rule: {factor.scoringRule}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
                  Confidence: {project.risk.confidence.level} ({project.risk.confidence.coveragePct}% data coverage; not a calibrated probability).
                  {project.risk.confidence.missingInputs.length ? ` Missing: ${project.risk.confidence.missingInputs.join(', ')}.` : ''}
                </p>
                {project.risk.modelValidation && (
                  <p className="mt-1 text-[10px] text-slate-500">
                    Historical model holdout: {project.risk.modelValidation.testSamples} test records of {project.risk.modelValidation.trainingSamples} training records;
                    cost MAE {project.risk.modelValidation.costMaePercentagePoints ?? 'not reported'} percentage points, delay MAE {project.risk.modelValidation.delayMaeDays ?? 'not reported'} days.
                  </p>
                )}
              </div>
            </article>

            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <SectionTitle
                icon={Sparkles}
                title="Project performance insights"
                subtitle="Snapshot of progress, pending actions, and practical next steps."
                color="text-amber-600"
              />
              <div className="mb-4 flex items-center justify-between rounded-xl bg-slate-50 p-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Physical progress</p>
                  <p className="mt-1 text-lg font-extrabold text-slate-900">{Math.round(project.project.progress)}%</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Pending tasks</p>
                  <p className="mt-1 text-lg font-extrabold text-slate-900">{project.pendingMilestones.length}</p>
                </div>
              </div>
              <div className="space-y-3">
                {project.insights.map((insight, index) => (
                  <div key={`${index}-${insight}`} className="flex gap-2.5 text-xs leading-relaxed text-slate-600">
                    {index === 0 ? <BrainCircuit className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}
                    <span>{insight}</span>
                  </div>
                ))}
              </div>
              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-600">Recorded budget utilization</span>
                  <span className="font-bold text-slate-900">{project.budgetForecast.utilizationPct ?? 'N/A'}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${project.budgetForecast.utilizationPct !== null && project.budgetForecast.utilizationPct >= 90 ? 'bg-rose-500' : 'bg-indigo-500'}`}
                    style={{ width: `${Math.min(100, Math.max(0, project.budgetForecast.utilizationPct ?? 0))}%` }}
                  />
                </div>
              </div>
            </article>
          </section>

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <SectionTitle
                icon={Coins}
                title="Budget and expense forecast"
                subtitle={`Estimate method: ${project.budgetForecast.method}. Forecasts are decision-support baselines, not guarantees.`}
                color="text-emerald-600"
              />
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-100 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Actual spend</p>
                  <p className="mt-1 text-sm font-extrabold text-slate-900">{money(project.budgetForecast.actualSpend)}</p>
                  <p className="mt-1 text-[10px] text-slate-500">
                    {project.budgetForecast.actualSpend === null ? 'No recorded expense values' : `of ${money(project.budgetForecast.approvedBudget)} approved`}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Projected variance</p>
                  <p className={`mt-1 text-sm font-extrabold ${project.budgetForecast.projectedVariance !== null && project.budgetForecast.projectedVariance > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {project.budgetForecast.projectedVariance !== null && project.budgetForecast.projectedVariance > 0 ? '+' : ''}{money(project.budgetForecast.projectedVariance)}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500">{project.budgetForecast.method}</p>
                </div>
                {!project.budgetForecast.dataSufficient && (
                  <p className="col-span-2 mt-3 rounded-lg border border-amber-100 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
                    Cost forecast unavailable or limited: record project expenses and progress updates to enable a more reliable estimate.
                  </p>
                )}
                <p className="col-span-2 mt-2 text-[10px] leading-relaxed text-slate-500">
                  {project.budgetForecast.expenseRecords60Days} recorded expense records in the last 60 days across {project.budgetForecast.observedSpendDays} observed days.
                  {project.budgetForecast.trendProjectedFinalCost !== null ? ` 60-day run-rate projection: ${money(project.budgetForecast.trendProjectedFinalCost)}.` : ' Recent expense history is too sparse for a run-rate projection.'}
                  {' '}Confidence is {project.budgetForecast.confidence.level} data coverage, not a probability.
                </p>
              </div>
              <div className="mt-4 rounded-xl bg-slate-50 p-3">
                <p className="text-xs font-bold text-slate-700">Recent expenditure trend</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
                  <span>Last 30 days: <strong>{money(project.budgetForecast.recent30DaySpend)}</strong></span>
                  <span>Previous 30 days: <strong>{money(project.budgetForecast.preceding30DaySpend)}</strong></span>
                  {project.budgetForecast.recentSpendChangePct !== null && (
                    <span className={`inline-flex items-center gap-1 font-bold ${project.budgetForecast.recentSpendChangePct > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                      {project.budgetForecast.recentSpendChangePct > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
                      {Math.abs(project.budgetForecast.recentSpendChangePct)}%
                    </span>
                  )}
                </div>
              </div>
            </article>

            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <SectionTitle
                icon={CalendarClock}
                title="Project delay prediction"
                subtitle={`Current progress: ${project.scheduleForecast.actualProgressPct}% · time-based plan: ${project.scheduleForecast.plannedProgressPct}%`}
                color="text-amber-600"
              />
              <div className="flex flex-col gap-3 rounded-xl bg-amber-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-semibold text-amber-900">Baseline estimated delay</p>
                  <p className="mt-1 text-2xl font-extrabold text-amber-950">{project.scheduleForecast.estimatedDelayDays}<span className="ml-1 text-sm font-bold">days</span></p>
                </div>
                <div className="sm:text-right">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800/70">Projected finish</p>
                  <p className="mt-1 text-sm font-bold text-amber-950">{dateLabel(project.scheduleForecast.predictedCompletionDate)}</p>
                </div>
              </div>
              <div className="mt-4">
                <p className="mb-2 text-xs font-bold text-slate-700">Milestone follow-up</p>
                {project.pendingMilestones.length ? (
                  <div className="max-h-36 space-y-2 overflow-y-auto pr-1">
                    {project.pendingMilestones.slice(0, 5).map((milestone) => (
                      <div key={milestone.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-800">{milestone.name}</p>
                          <p className="mt-0.5 text-[10px] text-slate-500">Due {dateLabel(milestone.plannedEndDate)} · {Math.round(milestone.progress)}% complete</p>
                        </div>
                        {milestone.isOverdue ? <RiskBadge tier="HIGH" /> : <Clock3 className="h-4 w-4 shrink-0 text-slate-400" />}
                      </div>
                    ))}
                  </div>
                ) : <p className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">No pending milestones are recorded.</p>}
              </div>
            </article>
          </section>

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
              <SectionTitle
                icon={Boxes}
                title="Material demand forecast"
                subtitle="Portfolio consumption estimates use authorized records. Reorder suggestions remain baselines, not procurement orders."
                color="text-blue-600"
              />
              {projectMaterials.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[600px] text-left">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <th className="px-2 py-2.5">Material</th><th className="px-2 py-2.5">Available</th><th className="px-2 py-2.5">30-day demand</th><th className="px-2 py-2.5">Suggested reorder</th><th className="px-2 py-2.5">Signal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projectMaterials.map((material) => (
                        <tr key={material.id} className="border-b border-slate-50 last:border-0">
                          <td className="px-2 py-3">
                            <span className="block text-xs font-bold text-slate-800">{material.name}</span>
                            <span className="text-[10px] text-slate-500">{material.method} · {material.dataConfidence.toLowerCase()} confidence</span>
                          </td>
                          <td className="px-2 py-3 text-xs text-slate-700">{material.currentStock === null ? 'Restricted' : `${material.currentStock} ${material.unit}`}</td>
                          <td className="px-2 py-3 text-xs text-slate-700">{material.forecast30DayDemand === null ? 'Insufficient data' : `${material.forecast30DayDemand.toFixed(1)} ${material.unit}`}</td>
                          <td className="px-2 py-3 text-xs font-semibold text-slate-700">{material.reorderQuantity === null ? 'N/A' : `${material.reorderQuantity.toFixed(1)} ${material.unit}`}</td>
                          <td className="px-2 py-3"><RiskBadge tier={material.risk} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">No project-linked material consumption records are available in the analysis window.</p>
              )}
            </article>

            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <SectionTitle
                icon={Users}
                title="Workforce signal"
                subtitle="Attendance is aggregated for the last 30 days. Individual worker details are not used in this view."
                color="text-violet-600"
              />
              <p className="text-3xl font-extrabold tracking-tight text-slate-900">{project.workforceRisk.dataSufficient ? `${project.workforceRisk.shortagePct}%` : 'N/A'}</p>
              <p className="mt-1 text-xs text-slate-500">{project.workforceRisk.dataSufficient ? 'equivalent absences / half-days' : 'insufficient attendance history'}</p>
              <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-3">
                <p className="text-xs font-semibold text-slate-700">{project.workforceRisk.attendanceRecords30Days} attendance records checked</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{project.workforceRisk.method}</p>
              </div>
              {project.workforceRisk.shortagePct >= 20 && project.workforceRisk.dataSufficient && (
                <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">Review trade coverage and attendance for work packages scheduled in the next two weeks.</p>
              )}
            </article>
          </section>

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
              <SectionTitle
                icon={MessageSquareText}
                title="Construction assistant"
                subtitle="Ask follow-up questions about this project. A loopback-only local model receives the authorized live data and recent conversation."
                color="text-indigo-600"
              />
              <div className="mb-4 flex flex-wrap gap-2">
                {prompts.map((prompt) => (
                  <button
                    type="button"
                    key={prompt}
                    disabled={!project || isAsking}
                    onClick={() => void sendQuestion(prompt)}
                    className="rounded-full border border-slate-200 px-3 py-1.5 text-[10px] font-semibold text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <div aria-live="polite" className="mb-4 max-h-64 space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-3">
                {messages.map((message, index) => (
                  <div key={`${index}-${message.role}`} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <p className={`max-w-[90%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${message.role === 'user' ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}>
                      {message.content}
                    </p>
                  </div>
                ))}
                {isAsking && <div className="flex items-center gap-2 px-2 text-xs text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Checking authorized project records...</div>}
              </div>
              <form id="construction-assistant-form" onSubmit={submitQuestion} className="flex gap-2">
                <input
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  minLength={3}
                  maxLength={1000}
                  disabled={!project || isAsking}
                  placeholder="Ask about delays, budget, materials or risk..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                />
                <button type="submit" disabled={!project || isAsking || question.trim().length < 3} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                  <Send className="h-3.5 w-3.5" /><span className="hidden sm:inline">Ask</span>
                </button>
              </form>
              <p className="mt-2 text-[10px] text-slate-400">Project data is sent only to the configured local Ollama service. If it is unavailable, responses are labeled as a data-only fallback.</p>
            </article>

            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <SectionTitle
                icon={Clock3}
                title="Weekly project insights"
                subtitle="Actionable observations generated from this analysis snapshot."
                color="text-cyan-700"
              />
              <div className="space-y-3">
                {data.weeklyInsights.filter((insight) => insight.projectId === project.project.id).map((item, index) => (
                  <div key={`${index}-${item.insight}`} className="rounded-xl border border-slate-100 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Current snapshot</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{item.insight}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-xl bg-indigo-50 p-3 text-[11px] leading-relaxed text-indigo-900">
                Historical weekly snapshots are not available yet. Refreshing analysis stores a new dated risk assessment for future comparison.
              </div>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h4 className="mb-2 text-xs font-bold text-slate-800">Saved analysis history</h4>
                {historyWarning ? <p className="text-[11px] text-rose-700">{historyWarning}</p> : (
                  <div className="space-y-2">
                    {history.filter((item) => item.project.id === project.project.id).slice(0, 3).map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-semibold text-slate-700">{dateLabel(item.predictionDate)}</p>
                          <p className="text-[10px] text-slate-500">{item.modelVersion} · {item.estimatedDelayDays} delay days</p>
                        </div>
                        <RiskBadge tier={item.costRiskTier} />
                      </div>
                    ))}
                    {!history.some((item) => item.project.id === project.project.id) && (
                      <p className="text-[11px] text-slate-500">No earlier saved analysis is available.</p>
                    )}
                  </div>
                )}
              </div>
            </article>
          </section>

          <p className="text-center text-[10px] text-slate-400">
            Analysis created {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(data.analyzedAt))}.
            {' '}Predictions are decision-support estimates and should be validated against site conditions.
          </p>
        </>
      ) : null}
    </div>
  );
};

export default AIRiskPage;
