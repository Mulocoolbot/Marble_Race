import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LogoLoadingScreen } from '../LogoLoadingScreen';
import { LogoWipeTransition } from '../LogoWipeTransition';
import { MarbleGpLogo } from '../MarbleGpLogo';

describe('Marble GP Brand & Transition Components', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders MarbleGpLogo in full, mark, and compact variants with MotoGP palette', () => {
    const { rerender } = render(<MarbleGpLogo variant="full" size="md" decorative={false} />);
    const fullLogo = screen.getByRole('img', { name: 'Marble GP' });
    expect(fullLogo).toBeInTheDocument();
    expect(fullLogo.innerHTML).toContain('#E10600');
    expect(fullLogo.innerHTML).toContain('#0A0C10');
    expect(fullLogo.innerHTML).toContain('#F4F6FA');

    rerender(<MarbleGpLogo variant="mark" size="sm" decorative={false} />);
    expect(screen.getByRole('img', { name: 'Marble GP' })).toHaveAttribute('width', '28');

    rerender(<MarbleGpLogo variant="compact" size="lg" decorative={false} animated />);
    const compactLogo = screen.getByRole('img', { name: 'Marble GP' });
    expect(compactLogo).toHaveAttribute('width', '160');
    expect(compactLogo.getAttribute('class')).toContain('mgp-logo-pulse');
  });

  it('renders LogoLoadingScreen with looping status, detail, and accessible attributes across variants', () => {
    const { rerender } = render(
      <LogoLoadingScreen
        variant="panel"
        status="Loading Live 3D Race Arena..."
        detail="Preparing Three.js, Rapier3D WASM & TTS voice model"
      />,
    );

    const statusNode = screen.getByRole('status');
    expect(statusNode).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Loading Live 3D Race Arena...')).toBeInTheDocument();
    expect(
      screen.getByText('Preparing Three.js, Rapier3D WASM & TTS voice model'),
    ).toBeInTheDocument();

    rerender(<LogoLoadingScreen variant="fullscreen" />);
    expect(screen.getByText('Loading Marble GP...')).toBeInTheDocument();
    expect(screen.getByRole('status').className).toContain('fixed inset-0');

    rerender(<LogoLoadingScreen variant="overlay" status="Initializing Physics" />);
    expect(screen.getByRole('status').className).toContain('absolute inset-0');
    expect(screen.getByText('Initializing Physics')).toBeInTheDocument();
  });

  it('keeps LogoWipeTransition idle on mount by default and animates in -> hold -> out -> idle on triggerKey change', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    const { rerender } = render(
      <LogoWipeTransition
        triggerKey="home"
        label="GARAGE SAVE SLOTS"
        durationMs={700}
        onComplete={onComplete}
      />,
    );

    expect(screen.queryByTestId('logo-wipe-transition')).not.toBeInTheDocument();

    rerender(
      <LogoWipeTransition
        triggerKey="slots"
        label="GARAGE SAVE SLOTS"
        durationMs={700}
        onComplete={onComplete}
      />,
    );

    const wipe = screen.getByTestId('logo-wipe-transition');
    expect(wipe).toHaveAttribute('data-wipe-phase', 'in');
    expect(wipe.className).toContain('pointer-events-none');
    expect((wipe.firstElementChild as HTMLElement).style.animationDuration).toBe('252ms');
    expect(screen.getByText('GARAGE SAVE SLOTS')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(Math.round(700 * 0.36));
    });
    const holdWipe = screen.getByTestId('logo-wipe-transition');
    expect(holdWipe).toHaveAttribute('data-wipe-phase', 'hold');
    expect(holdWipe.className).toContain('pointer-events-none');

    act(() => {
      vi.advanceTimersByTime(Math.round(700 * 0.62) - Math.round(700 * 0.36));
    });
    const outWipe = screen.getByTestId('logo-wipe-transition');
    expect(outWipe).toHaveAttribute('data-wipe-phase', 'out');
    expect(outWipe.className).toContain('pointer-events-none');
    expect((outWipe.firstElementChild as HTMLElement).style.animationDuration).toBe('266ms');

    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(screen.queryByTestId('logo-wipe-transition')).not.toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('supports triggerOnMount, container scope, and rapid consecutive triggerKey updates without timer leaks', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();

    const { rerender, unmount } = render(
      <LogoWipeTransition
        triggerKey="QUALIFYING_SPRINT"
        label="QUALIFYING SPRINT"
        durationMs={500}
        triggerOnMount
        scope="container"
        onComplete={onComplete}
      />,
    );

    const initialWipe = screen.getByTestId('logo-wipe-transition');
    expect(initialWipe).toHaveAttribute('data-wipe-phase', 'in');
    expect(initialWipe.className).toContain('absolute inset-0');

    act(() => {
      vi.advanceTimersByTime(150);
    });

    rerender(
      <LogoWipeTransition
        triggerKey="GRID_READY"
        label="STARTING GRID"
        durationMs={500}
        triggerOnMount
        scope="container"
        onComplete={onComplete}
      />,
    );

    expect(screen.getByTestId('logo-wipe-transition')).toHaveAttribute('data-wipe-phase', 'in');
    expect(screen.getByText('STARTING GRID')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId('logo-wipe-transition')).not.toBeInTheDocument();
    expect(onComplete).toHaveBeenCalledTimes(1);

    rerender(
      <LogoWipeTransition
        triggerKey="RACING_10_LAPS"
        label="LIGHTS OUT"
        durationMs={500}
        triggerOnMount
        scope="container"
        onComplete={onComplete}
      />,
    );
    unmount();

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
