import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../../shared/i18n';
import { MoreMenu } from './MoreMenu';

describe('MoreMenu keyboard interaction', () => {
  it('navigates its actions and runs the selected action', async () => {
    const user = userEvent.setup();
    const onSettings = vi.fn();
    const onCommand = vi.fn();
    render(
      <MoreMenu
        t={createTranslator('en')}
        commandShortcut="⌘K"
        onCommand={onCommand}
        onOutline={vi.fn()}
        onSettings={onSettings}
        onClose={vi.fn()}
      />,
    );
    const menu = screen.getByRole('group', { name: 'More actions' });
    expect(document.activeElement).toBe(menu);
    fireEvent.keyDown(menu, { key: 'Enter' });
    expect(onCommand).toHaveBeenCalledOnce();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reader settings' }));
    await user.keyboard('{Enter}');
    expect(onSettings).toHaveBeenCalledOnce();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Command center/ }));
  });

  it('restores trigger focus when Escape closes the popover', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>More</button>
          {open && (
            <MoreMenu
              t={createTranslator('en')}
              commandShortcut="⌘K"
              onCommand={vi.fn()}
              onOutline={vi.fn()}
              onSettings={vi.fn()}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'More' });
    await user.click(trigger);
    await user.keyboard('{ArrowDown}{Escape}');
    expect(screen.queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
