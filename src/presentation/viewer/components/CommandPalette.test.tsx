import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createShortcutLabels } from '../../../core/shortcuts';
import { createTranslator } from '../../../shared/i18n';
import { CommandPalette } from './CommandPalette';

function Harness({
  onFolder = vi.fn(),
  onClose = vi.fn(),
  mode = 'default',
}: {
  onFolder?: () => void;
  onClose?: () => void;
  mode?: 'default' | 'recent';
}) {
  const [query, setQuery] = useState('');
  return (
    <CommandPalette
      query={query}
      mode={mode}
      matches={[]}
      workspaceMatches={[]}
      recent={[]}
      shortcuts={createShortcutLabels()}
      t={createTranslator('en')}
      onQuery={setQuery}
      onClose={onClose}
      onFile={vi.fn()}
      onFolder={onFolder}
      onUrl={vi.fn()}
      onTypedUrl={vi.fn()}
      onWorkspace={vi.fn()}
      onOutline={vi.fn()}
      onQuietMode={vi.fn()}
      onLightTheme={vi.fn()}
      onDarkTheme={vi.fn()}
      onSettings={vi.fn()}
      onRecent={vi.fn()}
      onMatch={vi.fn()}
      onWorkspaceFile={vi.fn()}
    />
  );
}

describe('CommandPalette keyboard selection', () => {
  it('keeps input focus while selecting and permits typing to refine the query', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Command center' });
    await waitFor(() => expect(document.activeElement).toBe(input));

    await user.keyboard('{ArrowDown}');
    const selected = screen.getByRole('option', { selected: true });
    expect(selected.textContent).toContain('Open folder');
    expect(input.getAttribute('aria-activedescendant')).toBe(selected.id);
    expect(document.activeElement).toBe(input);

    await user.type(input, 'dark');
    expect((input as HTMLInputElement).value).toBe('dark');
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Use dark theme');
    expect(document.activeElement).toBe(input);
  });

  it('runs the selected row with Enter and does not run commands during IME composition', async () => {
    const user = userEvent.setup();
    const onFolder = vi.fn();
    render(<Harness onFolder={onFolder} />);
    const input = screen.getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    await user.keyboard('{ArrowDown}');

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onFolder).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(onFolder).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onFolder).toHaveBeenCalledOnce();
  });

  it('wraps upward and omits the active descendant when there are no results', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('Reader settings');
    await user.type(input, 'no-command-can-match-this');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(document.activeElement).toBe(input);
  });

  it('closes on the backdrop and restores the original trigger focus', async () => {
    const user = userEvent.setup();
    function ModalHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open palette</button>
          {open && <Harness onClose={() => setOpen(false)} />}
        </>
      );
    }
    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Open palette' });
    await user.click(trigger);
    const input = screen.getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    await user.click(input);
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.click(document.querySelector('.command-backdrop')!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.inert).not.toBe(true);
  });

  it('keeps input focus when clicking a result and handles an empty recent list', async () => {
    const user = userEvent.setup();
    const onFolder = vi.fn();
    const { unmount } = render(<Harness onFolder={onFolder} />);
    const input = screen.getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    await user.click(screen.getByRole('option', { name: /Open folder/ }));
    expect(onFolder).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(input);
    unmount();
    render(<Harness mode="recent" />);
    const recentInput = screen.getByRole('combobox');
    await waitFor(() => expect(document.activeElement).toBe(recentInput));
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(recentInput.hasAttribute('aria-activedescendant')).toBe(false);
    await user.keyboard('{ArrowUp}{Enter}');
    expect(document.activeElement).toBe(recentInput);
  });
});
