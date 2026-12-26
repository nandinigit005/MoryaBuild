import bcrypt from 'bcryptjs';
import axios from 'axios';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from './app';
import { prisma } from './lib/prisma';

const uniqueSuffix = () => `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;

const buildToken = async (email: string) => {
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'MoryaAdmin@2026' });
  if (response.status !== 200) throw new Error(`Login failed for ${email}: ${response.body?.error || response.text}`);
  return response.body.token as string;
};

describe('AI analysis API', () => {
  const projectIds: string[] = [];
  const clientIds: string[] = [];
  const userIds: string[] = [];
  const materialIds: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    if (projectIds.length) {
      await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
      projectIds.length = 0;
    }
    if (materialIds.length) {
      await prisma.material.deleteMany({ where: { id: { in: materialIds } } });
      materialIds.length = 0;
    }
    if (userIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      userIds.length = 0;
    }
    if (clientIds.length) {
      await prisma.client.deleteMany({ where: { id: { in: clientIds } } });
      clientIds.length = 0;
    }
  });

  it('requires an authenticated session for analysis, history, and assistant requests', async () => {
    const [analysis, history, assistant, report] = await Promise.all([
      request(app).post('/api/ai/analyze').send({}),
      request(app).get('/api/ai/history'),
      request(app).post('/api/ai/assistant').send({ question: 'What is my project risk?' }),
      request(app).post('/api/ai/reports').send({ projectId: '00000000-0000-0000-0000-000000000000' }),
    ]);

    expect(analysis.status).toBe(401);
    expect(history.status).toBe(401);
    expect(assistant.status).toBe(401);
    expect(report.status).toBe(401);
  });

  it('limits project analyses by assignment and persists authorized predictions', async () => {
    const managerToken = await buildToken('sachin.more@moryaenterprises.com');
    const otherManagerToken = await buildToken('nikhil.jagtap@moryaenterprises.com');
    const manager = await prisma.user.findUniqueOrThrow({
      where: { email: 'sachin.more@moryaenterprises.com' },
      select: { id: true },
    });
    const client = await prisma.client.create({
      data: { name: `AI API Client ${uniqueSuffix()}`, email: `ai-api-${uniqueSuffix()}@example.com` },
    });
    clientIds.push(client.id);
    const project = await prisma.project.create({
      data: {
        projectCode: `ZZ-AI-${uniqueSuffix()}`,
        name: 'AI authorization test project',
        location: 'Pune',
        contractAmount: 120000,
        approvedBudget: 100000,
        plannedStartDate: new Date('2025-01-01'),
        expectedCompletionDate: new Date('2027-01-01'),
        status: 'IN_PROGRESS',
        progress: 35,
        clientId: client.id,
        projectManagerId: manager.id,
      },
    });
    projectIds.push(project.id);
    await prisma.expense.create({
      data: {
        projectId: project.id,
        category: 'MATERIALS',
        description: 'Unapproved recorded material expense',
        amount: 12000,
        expenseDate: new Date(Date.now() - 2 * 86400000),
        approvalStatus: 'PENDING',
        createdById: manager.id,
      },
    });
    const material = await prisma.material.create({
      data: {
        code: `AI-MAT-${uniqueSuffix()}`,
        name: 'Risk test cement',
        unit: 'BAGS',
        currentStock: 20,
        minimumThreshold: 10,
        unitPrice: 50,
      },
    });
    materialIds.push(material.id);
    for (const [daysAgo, quantity] of [[20, 8], [10, 10], [1, 12]]) {
      await prisma.inventoryMovement.create({
        data: {
          materialId: material.id,
          projectId: project.id,
          movementType: 'PROJECT_CONSUMPTION',
          quantity,
          unitPrice: 50,
          totalCost: quantity * 50,
          createdAt: new Date(Date.now() - daysAgo * 86400000),
        },
      });
    }

    const analysis = await request(app)
      .post('/api/ai/analyze')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id });

    expect(analysis.status).toBe(200);
    expect(analysis.body.projects).toHaveLength(1);
    expect(analysis.body.projects[0].project.id).toBe(project.id);
    expect(analysis.body.projects[0].budgetForecast.actualSpend).toBe(12000);
    expect(analysis.body.projects[0].budgetForecast.dataSufficient).toBe(true);
    expect(analysis.body.projects[0].risk.components.find((item: { key: string }) => item.key === 'COST').score).not.toBeNull();
    expect(['BASELINE', 'HISTORICAL_ML']).toContain(analysis.body.projects[0].risk.source);
    expect(analysis.body.projects[0].budgetForecast.method).toMatch(/baseline/i);
    expect(analysis.body.projects[0].risk.thresholds).toEqual({ low: '0-34', medium: '35-69', high: '70-100' });
    expect(analysis.body.projects[0].risk.components).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'COST', scoringRule: expect.any(String), explanation: expect.any(String) }),
      expect.objectContaining({ key: 'SCHEDULE', scoringRule: expect.any(String), explanation: expect.any(String) }),
    ]));
    const cementForecast = analysis.body.materialsForecast.find((item: { id: string }) => item.id === material.id);
    expect(cementForecast).toMatchObject({
      id: material.id,
      dataSufficient: true,
      risk: 'HIGH',
    });
    expect(cementForecast.forecast30DayDemand).toBeGreaterThan(30);
    expect(cementForecast.reorderQuantity).toBeCloseTo(cementForecast.forecast30DayDemand - 10);

    const history = await request(app)
      .get(`/api/ai/history?projectId=${project.id}`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(history.status).toBe(200);
    expect(history.body.predictions[0]).toMatchObject({
      project: { id: project.id },
      modelVersion: analysis.body.projects[0].risk.modelVersion,
      costForecastAvailable: true,
    });
    expect(history.body.predictions[0].confidenceScore).toBeGreaterThan(0);

    const localLlm = vi.spyOn(axios, 'post').mockResolvedValue({
      data: { message: { content: 'The project is behind schedule; resolve the outstanding site blockers first.' } },
    } as never);
    const assistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        projectId: project.id,
        question: 'Which materials are running low?',
        conversation: Array.from({ length: 11 }, (_, index) => ({
          role: index % 2 === 0 ? 'user' as const : 'assistant' as const,
          content: index === 0
            ? 'Discarded first turn'
            : index === 10
              ? 'The prior risk was schedule slippage.'
              : `Context turn ${index}`,
        })),
      });
    expect(assistant.status).toBe(200);
    expect(assistant.body).toMatchObject({
      answer: 'The project is behind schedule; resolve the outstanding site blockers first.',
      provider: 'LOCAL_LLM',
      model: expect.any(String),
    });
    const llmCall = localLlm.mock.calls.find(([url]) => String(url).endsWith('/api/chat'));
    expect(llmCall).toBeDefined();
    const promptMessages = (llmCall?.[1] as { messages: Array<{ role: string; content: string }> }).messages;
    expect(JSON.stringify(promptMessages)).toContain('AI authorization test project');
    expect(JSON.stringify(promptMessages)).toContain('The prior risk was schedule slippage.');
    expect(JSON.stringify(promptMessages)).toContain('Risk test cement');
    expect(JSON.stringify(promptMessages)).not.toContain('Discarded first turn');
    expect(llmCall?.[2]).toMatchObject({ maxRedirects: 0, proxy: false });

    const report = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id });
    expect(report.status).toBe(200);
    expect(report.body).toMatchObject({
      report: 'The project is behind schedule; resolve the outstanding site blockers first.',
      generatedBy: 'LOCAL_LLM',
      projectId: project.id,
    });
    localLlm.mockRejectedValue(new Error('local model offline'));
    const fallback = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id, question: 'What is the current project risk?' });
    expect(fallback.status).toBe(200);
    expect(fallback.body.provider).toBe('RULE_BASED_FALLBACK');
    expect(fallback.body.warning).toContain('local generative model is unavailable');
    const fallbackReport = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id });
    expect(fallbackReport.status).toBe(200);
    expect(fallbackReport.body.generatedBy).toBe('BASELINE_TEMPLATE');
    expect(fallbackReport.body.report).toContain('## Risk assessment');
    const historyAfterAssistant = await request(app)
      .get(`/api/ai/history?projectId=${project.id}`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(historyAfterAssistant.body.predictions).toHaveLength(history.body.predictions.length);

    const forbiddenAnalysis = await request(app)
      .post('/api/ai/analyze')
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .send({ projectId: project.id });
    expect(forbiddenAnalysis.status).toBe(404);
    const forbiddenReport = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${otherManagerToken}`)
      .send({ projectId: project.id });
    expect(forbiddenReport.status).toBe(404);
  });

  it('omits cost forecasts and risk scores when expenses have not been recorded', async () => {
    const managerToken = await buildToken('sachin.more@moryaenterprises.com');
    const manager = await prisma.user.findUniqueOrThrow({
      where: { email: 'sachin.more@moryaenterprises.com' },
      select: { id: true },
    });
    const client = await prisma.client.create({
      data: { name: `AI Missing Expense Client ${uniqueSuffix()}`, email: `ai-no-expense-${uniqueSuffix()}@example.com` },
    });
    clientIds.push(client.id);
    const project = await prisma.project.create({
      data: {
        projectCode: `ZZ-AI-NO-EXPENSE-${uniqueSuffix()}`,
        name: 'AI project without expense history',
        location: 'Pune',
        contractAmount: 120000,
        approvedBudget: 100000,
        plannedStartDate: new Date('2025-01-01'),
        expectedCompletionDate: new Date('2027-01-01'),
        status: 'IN_PROGRESS',
        progress: 35,
        clientId: client.id,
        projectManagerId: manager.id,
      },
    });
    projectIds.push(project.id);

    const analysis = await request(app)
      .post('/api/ai/analyze')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id });

    expect(analysis.status).toBe(200);
    expect(analysis.body.projects[0].budgetForecast).toMatchObject({
      actualSpend: null,
      projectedFinalCost: null,
      projectedVariance: null,
      dataSufficient: false,
    });
    expect(analysis.body.projects[0].risk).toMatchObject({
      costScore: null,
      costTier: null,
    });
    expect(analysis.body.projects[0].risk.components.find((item: { key: string }) => item.key === 'COST')).toMatchObject({
      score: null,
      tier: null,
      dataSufficient: false,
    });
    expect(analysis.body.projects[0].risk.aggregation.includedComponents).not.toContain('COST');

    vi.spyOn(axios, 'post').mockRejectedValue(new Error('local model offline'));
    const assistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id, question: 'How can I reduce project costs?' });
    expect(assistant.status).toBe(200);
    expect(assistant.body.provider).toBe('RULE_BASED_FALLBACK');
    expect(assistant.body.answer).toContain('final-cost forecast is unavailable');

    const report = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ projectId: project.id });
    expect(report.status).toBe(200);
    expect(report.body.generatedBy).toBe('BASELINE_TEMPLATE');
    expect(report.body.report).toContain('Projected final cost: Unavailable');

    const history = await request(app)
      .get(`/api/ai/history?projectId=${project.id}`)
      .set('Authorization', `Bearer ${managerToken}`);
    expect(history.status).toBe(200);
    expect(history.body.predictions[0]).toMatchObject({
      costForecastAvailable: false,
      costRiskScore: null,
      costRiskTier: null,
      predictedFinalCost: null,
      budgetVarianceAmount: null,
    });
  });

  it('keeps client analysis within the client project scope and hides company stock', async () => {
    const ownEmail = `ai-client-${uniqueSuffix()}@example.com`;
    const otherEmail = `ai-client-other-${uniqueSuffix()}@example.com`;
    const [ownUser, otherUser] = await Promise.all([
      prisma.user.create({
        data: {
          email: ownEmail,
          passwordHash: await bcrypt.hash('SecurePass123!', 10),
          name: 'AI Client',
          role: 'CLIENT',
          clientProfile: { create: { name: 'AI Client', email: ownEmail } },
        },
      }),
      prisma.user.create({
        data: {
          email: otherEmail,
          passwordHash: await bcrypt.hash('SecurePass123!', 10),
          name: 'Other AI Client',
          role: 'CLIENT',
          clientProfile: { create: { name: 'Other AI Client', email: otherEmail } },
        },
      }),
    ]);
    userIds.push(ownUser.id, otherUser.id);
    const [ownClient, otherClient] = await Promise.all([
      prisma.client.findUniqueOrThrow({ where: { userId: ownUser.id }, select: { id: true } }),
      prisma.client.findUniqueOrThrow({ where: { userId: otherUser.id }, select: { id: true } }),
    ]);
    clientIds.push(ownClient.id, otherClient.id);
    const [ownProject, otherProject] = await Promise.all([
      prisma.project.create({
        data: {
          projectCode: `ZZ-AI-CLIENT-${uniqueSuffix()}`,
          name: 'Authorized client project',
          location: 'Pune',
          contractAmount: 50000,
          approvedBudget: 45000,
          plannedStartDate: new Date('2025-01-01'),
          expectedCompletionDate: new Date('2027-01-01'),
          progress: 20,
          clientId: ownClient.id,
        },
      }),
      prisma.project.create({
        data: {
          projectCode: `ZZ-AI-CLIENT-${uniqueSuffix()}`,
          name: 'Private other client project',
          location: 'Mumbai',
          contractAmount: 50000,
          approvedBudget: 45000,
          plannedStartDate: new Date('2025-01-01'),
          expectedCompletionDate: new Date('2027-01-01'),
          progress: 20,
          clientId: otherClient.id,
        },
      }),
    ]);
    projectIds.push(ownProject.id, otherProject.id);
    const material = await prisma.material.create({
      data: {
        code: `AI-CLIENT-MAT-${uniqueSuffix()}`,
        name: 'Client project steel',
        unit: 'KG',
        currentStock: 5,
        minimumThreshold: 3,
        unitPrice: 10,
      },
    });
    materialIds.push(material.id);
    await prisma.inventoryMovement.create({
      data: {
        materialId: material.id,
        projectId: ownProject.id,
        movementType: 'PROJECT_CONSUMPTION',
        quantity: 2,
        unitPrice: 10,
        totalCost: 20,
      },
    });
    const adminToken = await buildToken('aniket.desai@moryaenterprises.com');
    const staffAnalysis = await request(app)
      .post('/api/ai/analyze')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ projectId: ownProject.id });
    expect(staffAnalysis.status).toBe(200);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: ownEmail, password: 'SecurePass123!' });
    const clientToken = login.body.token as string;
    const localLlm = vi.spyOn(axios, 'post').mockResolvedValue({
      data: { message: { content: 'The authorized project has limited material history.' } },
    } as never);

    const adminReport = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ projectId: ownProject.id });
    expect(adminReport.status).toBe(200);
    expect(adminReport.body.generatedBy).toBe('LOCAL_LLM');
    expect(adminReport.body.projectId).toBe(ownProject.id);

    const response = await request(app)
      .post('/api/ai/analyze')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({});
    expect(response.status).toBe(200);
    expect(response.body.projects.map((item: { project: { id: string } }) => item.project.id)).toEqual([ownProject.id]);
    expect(response.body.projects[0].project.name).not.toContain('Private other');
    expect(response.body.materialsForecast[0].currentStock).toBeNull();
    expect(response.body.materialsForecast[0].reorderQuantity).toBeNull();
    expect(response.body.materialsForecast[0].risk).toBe('UNKNOWN');
    const history = await request(app)
      .get(`/api/ai/history?projectId=${ownProject.id}`)
      .set('Authorization', `Bearer ${clientToken}`);
    expect(history.status).toBe(200);
    expect(history.body.predictions[0]).not.toHaveProperty('featuresSnapshot');

    const ownAssistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ projectId: ownProject.id, question: 'How is this project progressing?' });
    expect(ownAssistant.status).toBe(200);
    expect(ownAssistant.body.provider).toBe('LOCAL_LLM');

    const ownReport = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ projectId: ownProject.id });
    expect(ownReport.status).toBe(200);
    expect(ownReport.body.projectId).toBe(ownProject.id);
    expect(ownReport.body.generatedBy).toBe('LOCAL_LLM');
    const clientLlmCalls = localLlm.mock.calls.filter(([url]) => String(url).endsWith('/api/chat'));
    const clientLlmCall = clientLlmCalls[clientLlmCalls.length - 1];
    const clientMessages = (clientLlmCall?.[1] as { messages: Array<{ role: string; content: string }> }).messages;
    const reportPrompt = clientMessages[1]?.content ?? '';
    const reportData = JSON.parse(reportPrompt.slice(reportPrompt.indexOf('\n') + 1)) as {
      project: { name: string };
      projectMaterials: Array<{ currentStock: number | null }>;
    };
    expect(reportData.project.name).toBe(ownProject.name);
    expect(reportData.projectMaterials[0]?.currentStock).toBeNull();
    expect(reportData.projectMaterials[0]?.currentStock).not.toBe(5);

    const forbiddenAssistant = await request(app)
      .post('/api/ai/assistant')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ projectId: otherProject.id, question: 'What is the project risk?' });
    expect(forbiddenAssistant.status).toBe(404);
    const forbiddenReport = await request(app)
      .post('/api/ai/reports')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ projectId: otherProject.id });
    expect(forbiddenReport.status).toBe(404);
  });
});
