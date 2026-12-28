import { describe, expect, it } from 'vitest';
import commands from './commands.bundle.json';
import { commandLabel } from './command-label.js';

describe('COM483 player-facing command name', () => {
  it('ships the upstream Train.csv name through the generated bundle and shared label API', () => {
    expect((commands as Record<string, { label: string }>)['483']?.label).toBe('斗虫');
    expect(commandLabel(483)).toBe('斗虫');
  });
});
