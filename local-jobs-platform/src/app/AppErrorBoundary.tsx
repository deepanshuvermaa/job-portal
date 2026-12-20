import { Component, type ErrorInfo, type ReactNode } from 'react';
import { CrashScreen } from './CrashScreen';
import { isChunkLoadError, reloadOnce, reportError } from './errorReporting';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
  offline: boolean;
}

/**
 * The last line of defence. A render error shows a recovery screen, never a blank page.
 *
 * A lazy route whose file vanished after a deploy reloads onto the new build once instead of being
 * reported: it is expected, and the reload fixes it.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, offline: false };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (isChunkLoadError(error) && reloadOnce()) return;
    reportError(error, { boundary: 'app', component: firstFrame(info.componentStack) });
    this.setState({ offline: window.navigator.onLine === false });
  }

  render(): ReactNode {
    return this.state.failed ? <CrashScreen offline={this.state.offline} /> : this.props.children;
  }
}

/** The innermost component name, short enough to be a useful tag. */
function firstFrame(stack: string | null | undefined): string {
  const match = stack?.match(/at (\S+)/);
  return match?.[1] ?? 'unknown';
}
