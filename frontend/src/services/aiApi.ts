import { getStoredAuthSession } from './auth';

const API_BASE_URL =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_URL) || 'http://localhost:5000/api';

export interface AiDataConfidence {
  level: 'LOW' | 'MEDIUM' | 'HIGH';
  coveragePct: number;
  basis: string;
  availableInputs: string[];
  missingInputs: string[];
}

export interface AiProjectAnalysis {
  project: {
    id: string;
    projectCode: string;
    name: string;
    status: string;
    progress: number;
    plannedStartDate: string;
    expectedCompletionDate: string;
  };
  risk: {
    score: number;
    tier: 'LOW' | 'MEDIUM' | 'HIGH';
    costScore: number | null;
    costTier: 'LOW' | 'MEDIUM' | 'HIGH' | null;
    scheduleScore: number;
    scheduleTier: 'LOW' | 'MEDIUM' | 'HIGH';
    source: 'HISTORICAL_ML' | 'BASELINE';
    method: string;
    modelVersion: string;
    reasons: string[];
    recommendations: string[];
    thresholds: { low: string; medium: string; high: string };
    aggregation: { method: string; includedComponents: string[] };
    components: Array<{
      key: 'COST' | 'SCHEDULE' | 'MATERIAL' | 'WORKFORCE';
      score: number | null;
      tier: 'LOW' | 'MEDIUM' | 'HIGH' | null;
      dataSufficient: boolean;
      explanation: string;
      scoringRule: string;
    }>;
    confidence: AiDataConfidence;
    modelValidation: {
      trainingSamples: number;
      testSamples: number;
      costMaePercentagePoints: number | null;
      delayMaeDays: number | null;
    } | null;
  };
  budgetForecast: {
    approvedBudget: number;
    actualSpend: number | null;
    projectedFinalCost: number | null;
    projectedVariance: number | null;
    utilizationPct: number | null;
    recent30DaySpend: number;
    preceding30DaySpend: number;
    recentSpendChangePct: number | null;
    trendProjectedFinalCost: number | null;
    expenseRecords60Days: number;
    observedSpendDays: number;
    dataConfidence: 'LOW' | 'MEDIUM' | 'HIGH';
    method: string;
    source: 'HISTORICAL_ML' | 'BASELINE';
    dataSufficient: boolean;
    confidence: AiDataConfidence;
  };
  scheduleForecast: {
    plannedProgressPct: number;
    actualProgressPct: number;
    progressGapPct: number;
    overdueMilestones: string[];
    estimatedDelayDays: number;
    predictedCompletionDate: string;
    riskScore: number;
    riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
    method: string;
    source: 'HISTORICAL_ML' | 'BASELINE';
    confidence: AiDataConfidence;
  };
  workforceRisk: {
    attendanceRecords30Days: number;
    absenceEquivalent: number;
    shortagePct: number;
    dataSufficient: boolean;
    method: string;
  };
  pendingMilestones: Array<{
    id: string;
    name: string;
    plannedEndDate: string;
    progress: number;
    isOverdue: boolean;
  }>;
  materialIds: string[];
  insights: string[];
  warnings: string[];
  analyzedAt: string;
}

export interface AiMaterialForecast {
  id: string;
  projectId: string;
  name: string;
  unit: string;
  currentStock: number | null;
  minimumStock: number | null;
  supplier: string | null;
  usageTransactions60Days: number;
  observedUsageDays: number;
  dataConfidence: 'LOW' | 'MEDIUM' | 'HIGH';
  forecast30DayDemand: number | null;
  reorderQuantity: number | null;
  risk: 'LOW' | 'HIGH' | 'UNKNOWN';
  method: string;
  explanation: string;
  dataSufficient: boolean;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiProjectReport {
  projectId: string;
  report: string;
  generatedBy: 'LOCAL_LLM' | 'BASELINE_TEMPLATE';
  model: string | null;
  warning: string | null;
  source: string;
  generatedAt: string;
}

export interface AiPredictionHistory {
  id: string;
  project: { id: string; projectCode: string; name: string };
  predictionDate: string;
  modelVersion: string;
  costForecastAvailable: boolean;
  costRiskScore: number | null;
  costRiskTier: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  predictedFinalCost: number | null;
  budgetVarianceAmount: number | null;
  scheduleRiskScore: number;
  scheduleRiskTier: 'LOW' | 'MEDIUM' | 'HIGH';
  estimatedDelayDays: number;
  confidenceScore: number;
}

const request = async <T>(path: string, options: RequestInit = {}): Promise<T> => {
  const session = getStoredAuthSession();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || 'AI service request failed.');
  }
  return data as T;
};

export const analyzeProjects = (projectId?: string) =>
  request<{
    projects: AiProjectAnalysis[];
    materialsForecast: AiMaterialForecast[];
    weeklyInsights: Array<{ projectId: string; projectName: string; insight: string; period: string }>;
    warnings: string[];
    analyzedAt: string;
  }>('/ai/analyze', {
    method: 'POST',
    body: JSON.stringify(projectId ? { projectId } : {}),
  });

export const askConstructionAssistant = (question: string, projectId?: string, conversation: AiChatMessage[] = []) =>
  request<{
    answer: string;
    projectId: string;
    source: string;
    analysisMethod: string;
    provider: 'LOCAL_LLM' | 'RULE_BASED_FALLBACK';
    model: string | null;
    warning: string | null;
    answeredAt: string;
  }>('/ai/assistant', {
    method: 'POST',
    body: JSON.stringify({ question, conversation, ...(projectId ? { projectId } : {}) }),
  });

export const generateAiProjectReport = (projectId: string) =>
  request<AiProjectReport>('/ai/reports', {
    method: 'POST',
    body: JSON.stringify({ projectId }),
  });

export const fetchAiHistory = (projectId?: string) => {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return request<{ predictions: AiPredictionHistory[] }>(`/ai/history${query}`);
};
