import DevHarness from './dev/DevHarness.jsx';

export default function App() {
  const isDev = new URLSearchParams(window.location.search).get('dev') === '1';

  if (isDev) return <DevHarness />;

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <p className="brand">BreakMyCode</p>
          <p className="tagline">Find the input that breaks your solution.</p>
        </div>
      </header>
      <main className="pane placeholder">
        <h1>Phase 1 in progress</h1>
        <p>
          The Python worker and test loop are being built. Open{' '}
          <a href="/?dev=1">the dev self-test</a> to verify them.
        </p>
      </main>
    </div>
  );
}
