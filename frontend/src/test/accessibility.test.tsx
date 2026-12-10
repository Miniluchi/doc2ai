import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { Source } from '../types/api';
import Login from '../pages/Login';
import Dashboard from '../pages/Dashboard';

/**
 * Accessibility check of the three screens with axe-core, against WCAG 2.0 and 2.1,
 * levels A and AA. jsdom does not lay out or paint, so the rules that need rendering
 * (colour contrast) are out of reach here and are checked in a real browser.
 */
async function wcagViolations(): Promise<string[]> {
  const results = await axe.run(document.body, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.map(
    (v) => `${v.id} (${v.impact ?? 'n/a'}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

const auth = vi.hoisted(() => ({
  status: 'authenticated' as 'authenticated' | 'unauthenticated',
  error: null as string | null,
}));

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    status: auth.status,
    account: { email: 'owner@example.com', name: 'Owner' },
    error: auth.error,
    isSigningIn: false,
    signIn: vi.fn(),
    signOut: vi.fn(),
  }),
}));

const source: Source = {
  id: 'src-1',
  name: 'Team documentation',
  platform: 'googledrive',
  status: 'active',
  lastSync: '2026-12-10T08:00:00.000Z',
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-10T08:00:00.000Z',
  config: {
    credentials: null,
    sourcePath: 'root',
    destination: 'team-docs',
    filters: { extensions: ['.docx', '.pdf'], excludePatterns: [] },
  },
  jobs: [],
};

vi.mock('../hooks/useSources', () => ({
  useSources: () => ({ sources: [source], loading: false, error: null, refetch: vi.fn() }),
  useSourceStats: () => ({
    stats: { totalSources: 1, activeSources: 1 },
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSourceActions: () => ({
    createSource: vi.fn(),
    updateSource: vi.fn(),
    deleteSource: vi.fn(),
    testConnection: vi.fn(),
    syncSource: vi.fn(),
  }),
}));

vi.mock('../hooks/useMonitoring', () => ({
  useMonitoring: () => ({
    status: { isRunning: true, totalActiveSources: 1 },
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock('../hooks/useConversions', () => ({
  useConversionStats: () => ({
    stats: { recent: 3 },
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock('../services/api', () => ({
  sourcesApi: {
    getGoogleDriveFolders: vi.fn().mockResolvedValue({ success: true, data: [] }),
    previewGoogleDriveFiles: vi.fn().mockResolvedValue({ success: true, data: { files: [] } }),
  },
}));

describe('accessibility (axe-core, WCAG 2.1 A/AA)', () => {
  beforeEach(() => {
    cleanup();
    auth.status = 'authenticated';
    auth.error = null;
  });

  it('sign-in screen, including its error message', async () => {
    auth.status = 'unauthenticated';
    auth.error = 'This Google account is not the owner of this Doc2AI instance.';
    render(<Login />);
    expect(await wcagViolations()).toEqual([]);
  });

  it('dashboard with a source, and the source menu open', async () => {
    const user = userEvent.setup();
    const { container } = render(<Dashboard />);
    expect(await screen.findByText('Team documentation')).toBeInTheDocument();
    expect(await wcagViolations()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Actions for Team documentation' }));
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    expect(await wcagViolations()).toEqual([]);
    // jsdom has no layout, so axe cannot tell that the page behind an open menu still holds
    // focusable buttons (aria-hidden-focus). Check directly that the menu does not hide it.
    expect(container).not.toHaveAttribute('aria-hidden');
  });

  it('add-source dialog, after submitting it empty', async () => {
    const user = userEvent.setup();
    render(<Dashboard />);
    await user.click(screen.getByRole('button', { name: /add source/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(
      [...dialog.querySelectorAll('button')].find((b) => b.textContent?.includes('Create source'))!,
    );
    expect(dialog.querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(await wcagViolations()).toEqual([]);
  });
});
