import React, { useState, useCallback, useEffect } from 'react';
import Navbar from './components/Navbar.jsx';
import UploadPage from './components/UploadPage.jsx';
import PreviewPage from './components/PreviewPage.jsx';
import BankPage from './components/BankPage.jsx';
import MockTestPage from './components/MockTestPage.jsx';
import ResultPage from './components/ResultPage.jsx';
import HistoryPage from './components/HistoryPage.jsx';
import ExamSetupPage from './components/ExamSetupPage.jsx';
import AuthPage from './components/AuthPage.jsx';
import HomePage from './components/HomePage.jsx';
import LandingPage from './components/LandingPage.jsx';
import AccountPage from './components/AccountPage.jsx';
import { computeExamScore } from './lib/scoring.js';
import { DEFAULT_EXAM_CONFIG, normalizeExamConfig } from './lib/examConfig.js';
import { AlertBanner } from './components/ui.jsx';
import {
  checkMongoHealth,
  checkMongoDebug,
  loadQuestions,
  saveQuestions,
  clearQuestions,
  loadPassages,
  savePassages,
  loadDiagnostics,
  saveDiagnostics,
  loadHistory,
  saveAttempt,
  deleteAttempt,
  clearHistory,
  loadExamConfig,
  saveExamConfig,
  getAuthToken,
  getStoredUser,
  fetchCurrentUser,
  loginUser,
  signupUser,
  logoutUser,
  clearLocalUserData,
  isDemoMode,
  setDemoMode,
  getWorkspaceId,
  setWorkspaceId,
} from './lib/storage.js';

export default function App() {
  const [activePage, setActivePage] = useState('home');
  const [questions, setQuestions] = useState(null);
  const [passages, setPassages] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [history, setHistory] = useState(null);
  const [mongoStatus, setMongoStatus] = useState({ connected: false, dbName: 'exam_simulator' });
  const [examConfig, setExamConfig] = useState(DEFAULT_EXAM_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [authUser, setAuthUser] = useState(getStoredUser() || (isDemoMode() ? { name: 'Demo User', email: 'demo@local', demo: true } : null));
  const [authChecking, setAuthChecking] = useState(Boolean(getAuthToken()));
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authScreen, setAuthScreen] = useState('landing'); // landing | login | signup
  const [workspaceId, setWorkspaceIdState] = useState(getWorkspaceId());

  useEffect(() => {
    let mounted = true;
    (async () => {
      const token = getAuthToken();
      if (!token) {
        if (mounted) { setAuthChecking(false); setLoaded(true); }
        return;
      }
      try {
        const me = await fetchCurrentUser();
        if (!mounted) return;
        setAuthUser(me);
      } catch {
        if (!mounted) return;
        logoutUser();
        setAuthUser(null);
      } finally {
        if (mounted) setAuthChecking(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    if (!authUser) {
      setQuestions([]);
      setPassages({});
      setDiagnostics(null);
      setHistory([]);
      setLoaded(!authChecking);
      return () => { mounted = false; };
    }
    (async () => {
      const [health, qs, ps, diag, hist, cfg] = await Promise.all([
        checkMongoHealth(),
        loadQuestions(),
        loadPassages(),
        loadDiagnostics(),
        loadHistory(),
        loadExamConfig(),
      ]);
      if (mounted) {
        setMongoStatus(health);
        setQuestions(Array.isArray(qs) ? qs : []);
        setPassages(ps && typeof ps === 'object' ? ps : {});
        setDiagnostics(diag);
        setHistory(Array.isArray(hist) ? hist : []);
        if (cfg) setExamConfig(normalizeExamConfig(cfg));
        setLoaded(true);
      }
    })();
    return () => { mounted = false; };
  }, [authUser, authChecking]);

  async function handleLogin(payload) {
    setAuthBusy(true); setAuthError('');
    try {
      const data = await loginUser(payload);
      setAuthUser(data.user);
      setActivePage('upload');
    } catch (err) {
      setAuthError(err?.message || 'Login failed.');
    } finally { setAuthBusy(false); }
  }

  async function handleSignup(payload) {
    setAuthBusy(true); setAuthError('');
    try {
      const data = await signupUser(payload);
      setAuthUser(data.user);
      setActivePage('upload');
    } catch (err) {
      setAuthError(err?.message || 'Signup failed.');
    } finally { setAuthBusy(false); }
  }

  async function handleLogout() {
    logoutUser();
    setDemoMode(false);
    await clearLocalUserData();
    setAuthUser(null);
    setQuestions([]);
    setPassages({});
    setDiagnostics(null);
    setHistory([]);
    setLastResult(null);
    setPreviewData(null);
    setRetakeQuestions(null);
    setAuthScreen('landing');
    setActivePage('home');
  }

  async function handleSwitchWorkspace(nextId) {
    const clean = (nextId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'default';
    setWorkspaceId(clean);
    setWorkspaceIdState(clean);
    setPreviewData(null);
    setLastResult(null);
    setRetakeQuestions(null);
    setLoaded(false);
    const [health, qs, ps, diag, hist, cfg] = await Promise.all([
      checkMongoHealth(),
      loadQuestions(),
      loadPassages(),
      loadDiagnostics(),
      loadHistory(),
      loadExamConfig(),
    ]);
    setMongoStatus(health);
    setQuestions(Array.isArray(qs) ? qs : []);
    setPassages(ps && typeof ps === 'object' ? ps : {});
    setDiagnostics(diag);
    setHistory(Array.isArray(hist) ? hist : []);
    if (cfg) setExamConfig(normalizeExamConfig(cfg));
    else setExamConfig(DEFAULT_EXAM_CONFIG);
    setLoaded(true);
    setActivePage('setup');
  }

  function handleDemo() {
    setDemoMode(true);
    setAuthUser({ name: 'Demo User', email: 'demo@local', demo: true });
    setAuthError('');
    setActivePage('home');
  }

  const handleSaveExamConfig = useCallback(async (nextConfig) => {
    const clean = normalizeExamConfig(nextConfig);
    setExamConfig(clean);
    await saveExamConfig(clean);
    return clean;
  }, []);

  const handleImportBackup = useCallback(async (payload) => {
    const nextQuestions = Array.isArray(payload?.questions) ? payload.questions : [];
    const nextPassages = payload?.passages && typeof payload.passages === 'object' ? payload.passages : {};
    const nextDiag = payload?.meta || payload?.diagnostics || null;
    const nextConfig = payload?.examConfig ? normalizeExamConfig(payload.examConfig) : examConfig;
    setQuestions(nextQuestions);
    setPassages(nextPassages);
    setDiagnostics(nextDiag);
    setExamConfig(nextConfig);
    await Promise.all([
      saveQuestions(nextQuestions),
      savePassages(nextPassages),
      saveExamConfig(nextConfig),
      nextDiag ? saveDiagnostics(nextDiag) : Promise.resolve(),
    ]);
  }, [examConfig]);

  const [previewData, setPreviewData] = useState(null); // { rows, stats, passages }
  const [lastResult, setLastResult] = useState(null);
  const [retakeQuestions, setRetakeQuestions] = useState(null);
  const [isExamActive, setIsExamActive] = useState(false);

  function handleParsed(rows, stats, parsedPassages, options = {}) {
    const append = Boolean(options.append) && previewData?.rows?.length;
    if (!append) {
      setPreviewData({ rows, stats, passages: parsedPassages || {} });
      setActivePage('preview');
      return;
    }
    const existing = previewData.rows || [];
    const byKey = new Map();
    for (const r of existing) {
      const key = r.questionId ? `id:${r.questionId}` : `no:${r.questionNumber}:${(r.text||'').slice(0,40)}`;
      byKey.set(key, r);
    }
    for (const r of rows) {
      const key = r.questionId ? `id:${r.questionId}` : `no:${r.questionNumber}:${(r.text||'').slice(0,40)}`;
      byKey.set(key, r); // latest batch wins
    }
    const mergedRows = Array.from(byKey.values()).sort((a,b)=>(a.questionNumber||0)-(b.questionNumber||0));
    const mergedPassages = { ...(previewData.passages || {}), ...(parsedPassages || {}) };
    const mergedStats = {
      ...(stats || {}),
      totalDetected: mergedRows.length,
      appendedFromBatch: rows.length,
      previousCount: existing.length,
      merged: true,
    };
    setPreviewData({ rows: mergedRows, stats: mergedStats, passages: mergedPassages });
    setActivePage('preview');
  }

  async function handleSaveToBank(newQuestions, newPassages, newDiagnostics) {
    const mergedQuestions = [...questions, ...newQuestions];
    const mergedPassages = { ...passages, ...(newPassages || {}) };
    setQuestions(mergedQuestions);
    setPassages(mergedPassages);
    await saveQuestions(mergedQuestions);
    await savePassages(mergedPassages);
    if (newDiagnostics) {
      setDiagnostics(newDiagnostics);
      await saveDiagnostics(newDiagnostics);
    }
    setPreviewData(null);
    setActivePage('bank');
  }

  async function handleUpdateBankQuestion(id, updater) {
    const updated = questions.map((q) => (q.id === id ? updater(q) : q));
    setQuestions(updated);
    await saveQuestions(updated);
  }

  async function handleDeleteQuestion(id) {
    const updated = questions.filter((q) => q.id !== id);
    setQuestions(updated);
    await saveQuestions(updated);
  }

  async function handleRemoveDuplicateQuestions() {
    const seen = new Set();
    const deduped = [];
    for (const q of questions) {
      const key = q.questionId
        ? `id:${q.questionId}`
        : `no:${q.questionNumber}|${(q.text || '').trim().toLowerCase().slice(0, 120)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(q);
    }
    if (deduped.length === questions.length) return 0;
    const removed = questions.length - deduped.length;
    setQuestions(deduped);
    await saveQuestions(deduped);
    return removed;
  }

  async function handleClearAllQuestions() {
    setQuestions([]);
    setPassages({});
    setDiagnostics(null);
    await clearQuestions();
  }

  const handleFinishTest = useCallback(async (result) => {
    const usedConfig = normalizeExamConfig(result.examConfig || examConfig);
    const scoreStats = computeExamScore(result.questions, result.answers, usedConfig);

    const attempt = {
      id: `attempt-${Date.now()}`,
      date: result.submittedAt,
      examName: usedConfig.name,
      score: scoreStats.correct,
      total: scoreStats.totalQuestions,
      marks: scoreStats.totalScore,
      maxMarks: scoreStats.dynamicMaxMarks,
      percentage: scoreStats.percentage,
      timeTakenSeconds: result.timeTakenSeconds,
    };

    const updatedHistory = await saveAttempt(attempt);
    setHistory(updatedHistory);
    setLastResult({ ...result, examConfig: usedConfig, stats: scoreStats });
    setActivePage('result');
  }, [examConfig]);

  function handleRetake(qs) {
    setRetakeQuestions(qs);
    setActivePage('test');
  }

  const handleClearRetake = useCallback(() => {
    setRetakeQuestions(null);
  }, []);

  const handleDeleteAttempt = useCallback(async (id) => {
    const updated = await deleteAttempt(id);
    setHistory(Array.isArray(updated) ? updated : []);
  }, []);

  const handleClearHistory = useCallback(async () => {
    const updated = await clearHistory();
    setHistory(Array.isArray(updated) ? updated : []);
  }, []);

  if (authChecking) {
    return <div className="min-h-screen grid place-items-center text-slate-500">Loading...</div>;
  }

  if (!authUser) {
    if (authScreen === 'landing') {
      return <LandingPage examConfig={examConfig} onSignIn={() => { setAuthScreen('login'); setAuthError(''); }} onSignUp={() => { setAuthScreen('signup'); setAuthError(''); }} onDemo={handleDemo} />;
    }
    return <AuthPage mode={authScreen === 'signup' ? 'signup' : 'login'} onLogin={handleLogin} onSignup={handleSignup} examConfig={examConfig} busy={authBusy} error={authError} onBack={() => { setAuthScreen('landing'); setAuthError(''); }} />;
  }

  return (
    <div className="min-h-screen">
      <Navbar
        activePage={activePage}
        onNavigate={setActivePage}
        questionCount={questions?.length ?? 0}
        isExamActive={isExamActive}
        mongoStatus={mongoStatus}
        examConfig={examConfig}
        authUser={authUser}
        onLogout={handleLogout}
        workspaceId={workspaceId}
      />

            {loaded && !isExamActive && authUser?.demo && (
        <div className="mx-auto max-w-[1220px] px-4 pt-4 sm:px-6">
          <AlertBanner tone="blue" title="Demo mode">
            You are using the demo. Data is saved locally in this browser only. Sign up to save your data to the database.
          </AlertBanner>
        </div>
      )}
      {loaded && !isExamActive && !authUser?.demo && !mongoStatus.connected && (
        <div className="mx-auto max-w-[1220px] px-4 pt-4 sm:px-6">
          <AlertBanner tone="amber" title="Database is not connected" >
            Saving to this browser only. Data will not sync to the database until the server connection is fixed.
            {mongoStatus.error ? ` (${mongoStatus.error})` : ''}
          </AlertBanner>
        </div>
      )}

      <main>
        {activePage === 'home' && (
          <HomePage
            examConfig={examConfig}
            questionCount={questions?.length ?? 0}
            mongoStatus={mongoStatus}
            onNavigate={setActivePage}
            authUser={authUser}
          />
        )}

        {activePage === 'upload' && (
          <UploadPage
            onParsed={handleParsed}
            examConfig={examConfig}
            onSaveExamConfig={handleSaveExamConfig}
            onGoToSetup={() => setActivePage('setup')}
            existingPreviewCount={previewData?.rows?.length || 0}
          />
        )}

        {activePage === 'setup' && (
          <ExamSetupPage
            examConfig={examConfig}
            questionCount={questions?.length ?? 0}
            onSave={handleSaveExamConfig}
            onStartTest={() => setActivePage('test')}
            onGoToUpload={() => setActivePage('upload')}
            workspaceId={workspaceId}
            onSwitchWorkspace={handleSwitchWorkspace}
          />
        )}

        {activePage === 'preview' && previewData && (
          <PreviewPage
            initialRows={previewData.rows}
            rawStats={previewData.stats}
            passages={previewData.passages}
            examConfig={examConfig}
            onSave={handleSaveToBank}
            onCancel={() => setActivePage('upload')}
          />
        )}

        {activePage === 'bank' && (
          <BankPage
            questions={questions || []}
            passages={passages || {}}
            diagnostics={diagnostics}
            examConfig={examConfig}
            onUpdateQuestion={handleUpdateBankQuestion}
            onDeleteQuestion={handleDeleteQuestion}
            onRemoveDuplicates={handleRemoveDuplicateQuestions}
            onClearAll={handleClearAllQuestions}
            onImportBackup={handleImportBackup}
            onGoToUpload={() => setActivePage('upload')}
            onStartTest={() => setActivePage('test')}
          />
        )}

        {activePage === 'test' && (
          <MockTestPage
            questions={questions || []}
            passages={passages || {}}
            examConfig={examConfig}
            initialRetakeQuestions={retakeQuestions}
            onClearRetake={handleClearRetake}
            onFinishTest={handleFinishTest}
            onGoToUpload={() => setActivePage('upload')}
            onGoToSetup={() => setActivePage('setup')}
            onExamActiveChange={setIsExamActive}
          />
        )}

        {activePage === 'result' && lastResult && (
          <ResultPage
            result={lastResult}
            examConfig={lastResult.examConfig || examConfig}
            onRetake={handleRetake}
            onBackToBank={() => setActivePage('bank')}
          />
        )}

        {activePage === 'history' && <HistoryPage history={history || []} onDeleteAttempt={handleDeleteAttempt} onClearHistory={handleClearHistory} />}
        {activePage === 'account' && <AccountPage authUser={authUser} onLogout={handleLogout} />}
      </main>
    </div>
  );
}
