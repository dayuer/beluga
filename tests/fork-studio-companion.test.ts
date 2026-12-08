import { describe, expect, it } from 'vitest';
import { isPadWidth, isTabletDimensions, webRootFrameStyle } from '../packages/companion/lib/fork/studio/breakpoints.js';
import {
  aggregatePlanProgress,
  buildStudioFeed,
  deriveWorkforceShift,
  filterStudioFeed,
} from '../packages/companion/lib/fork/studio/shift-model.js';
import type { ConvSummary, PlansView, TasksView, UsageView } from '../src/companion/protocol.js';

describe('Studio 手机与 Pad 双端响应式断点', () => {
  it('区分手机竖屏与 Pad 横屏分栏断点', () => {
    expect(isTabletDimensions(390, 844)).toBe(false);
    expect(isTabletDimensions(834, 1194)).toBe(true);
    expect(isPadWidth(834)).toBe(false);
    expect(isPadWidth(900)).toBe(true);
    expect(isPadWidth(1194)).toBe(true);
    expect(webRootFrameStyle(390).maxWidth).toBe(520);
    expect(webRootFrameStyle(1194).maxWidth).toBe(1440);
  });
});

describe('Studio 首页工人排班与限额换班推导', () => {
  const now = 1_765_000_000_000;

  it('识别在岗工人、待命工人与达到 100% 配额下线休息的工人', () => {
    const usage: UsageView[] = [
      {
        provider: 'Claude',
        runtime: 'claude',
        isDefault: true,
        updatedAt: now,
        windows: [
          { label: '5h', pct: 100, resetsAt: now + 25 * 60_000 },
          { label: 'Week', pct: 68, resetsAt: now + 86_400_000 },
        ],
      },
      {
        provider: 'Codex',
        runtime: 'codex',
        isDefault: false,
        updatedAt: now,
        windows: [{ label: '5h', pct: 46, resetsAt: now + 3_600_000 }],
      },
      {
        provider: 'Gemini',
        runtime: 'antigravity',
        isDefault: false,
        updatedAt: now,
        windows: [{ label: '5h', pct: 84, resetsAt: now + 3_600_000 }],
      },
    ];
    const running: ConvSummary[] = [
      {
        topic: 'conv:ws:calendar',
        title: '排班日历组件',
        status: 'working',
        harness: { runtime: 'codex', label: 'Codex', model: 'gpt-5' },
      },
    ];

    const summary = deriveWorkforceShift(usage, running);
    expect(summary.workingCount).toBe(1);
    expect(summary.readyCount).toBe(1);
    expect(summary.restingCount).toBe(1);
    expect(summary.rows.map((r) => [r.provider, r.status, r.usedPct, r.fatigued])).toEqual([
      ['Claude', 'resting', 100, false],
      ['Codex', 'working', 46, false],
      ['Gemini', 'ready', 84, true],
    ]);
    expect(summary.rows[0]?.resetsAt).toBe(now + 25 * 60_000);
  });
});

describe('Studio 首页 B+C 融合需求流聚合与胶囊过滤', () => {
  const plans: PlansView = {
    plans: [
      { id: 'p1', title: '饮水打卡双端适配', state: 'running', topic: 'conv:plan:p1', done: 3, total: 8 },
      { id: 'p2', title: '旧归档计划', state: 'archived', done: 4, total: 4 },
    ],
  };
  const running: ConvSummary[] = [
    { topic: 'conv:plan:p1', title: '饮水打卡双端适配', status: 'working' },
    { topic: 'conv:ws:csv', title: '账单导出修复', project: 'shop', status: 'idle', fresh: 2 },
  ];
  const tasks: TasksView = {
    projects: [
      {
        id: 'shop',
        name: 'shop',
        groups: [
          {
            status: 'in_review',
            label: 'In Review',
            tasks: [
              {
                id: 't1',
                topic: 'task:t1',
                key: 'SHP-9',
                title: '验收付款回执页',
                status: 'in_review',
                priority: 'high',
                updatedAt: 100,
              },
            ],
          },
        ],
      },
    ],
  };

  it('去重计划自有会话并支持按 all / needs / running / review 过滤', () => {
    const feed = buildStudioFeed({
      plans,
      running,
      tasks,
      needTopics: new Set(['plan:p1']),
    });
    expect(feed.map((f) => f.key)).toEqual(['plan:p1', 'conv:ws:csv', 'task:t1']);
    expect(filterStudioFeed(feed, 'needs').map((f) => f.key)).toEqual(['plan:p1']);
    expect(filterStudioFeed(feed, 'running').map((f) => f.key)).toEqual(['plan:p1', 'conv:ws:csv']);
    expect(filterStudioFeed(feed, 'review').map((f) => f.key)).toEqual(['conv:ws:csv', 'task:t1']);

    const prog = aggregatePlanProgress(plans);
    expect(prog).toEqual({ activeCount: 1, done: 3, total: 8, ratio: 3 / 8 });
  });
});
