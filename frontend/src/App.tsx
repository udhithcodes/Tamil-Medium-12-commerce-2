import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

const lazyPage = <T extends Record<string, React.ComponentType<any>>>(
  loader: () => Promise<T>,
  name: keyof T
) => lazy(() => loader().then((mod) => ({ default: mod[name] })));

const ChaptersPage = lazyPage(() => import('./pages/ChaptersPage'), 'ChaptersPage');
const QuestionsPage = lazyPage(() => import('./pages/QuestionsPage'), 'QuestionsPage');
const LearningSetupPage = lazyPage(() => import('./pages/LearningSetupPage'), 'LearningSetupPage');
const LearningSessionPage = lazyPage(() => import('./pages/LearningSessionPage'), 'LearningSessionPage');
const LearningResultsPage = lazyPage(() => import('./pages/LearningResultsPage'), 'LearningResultsPage');
const RealExamSetupPage = lazyPage(() => import('./pages/RealExamSetupPage'), 'RealExamSetupPage');
const RealExamInstructionsPage = lazyPage(
  () => import('./pages/RealExamInstructionsPage'),
  'RealExamInstructionsPage'
);
const RealExamTakePage = lazyPage(() => import('./pages/RealExamTakePage'), 'RealExamTakePage');
const RealExamResultsPage = lazyPage(() => import('./pages/RealExamResultsPage'), 'RealExamResultsPage');
const ExamHistoryPage = lazyPage(() => import('./pages/ExamHistoryPage'), 'ExamHistoryPage');
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'), 'ProfilePage');
const AdminDashboardPage = lazyPage(() => import('./pages/AdminDashboardPage'), 'AdminDashboardPage');
const AdminExtractionPage = lazyPage(() => import('./pages/AdminExtractionPage'), 'AdminExtractionPage');
const AdminQuestionsPage = lazyPage(() => import('./pages/AdminQuestionsPage'), 'AdminQuestionsPage');

const RouteFallback: React.FC = () => (
  <div className="min-h-[60vh] flex items-center justify-center bg-[#F0EADA]">
    <div className="text-center">
      <div className="w-9 h-9 border-4 border-espresso border-t-transparent rounded-full animate-spin mx-auto mb-2.5" />
      <p className="text-sm text-espresso-secondary font-medium">Loading page...</p>
    </div>
  </div>
);

const withLayout = (node: React.ReactNode, requireAdmin = false) => (
  <ProtectedRoute requireAdmin={requireAdmin}>
    <AppLayout>{node}</AppLayout>
  </ProtectedRoute>
);

export const App: React.FC = () => (
  <AuthProvider>
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={withLayout(<DashboardPage />)} />
          <Route path="/chapters" element={withLayout(<ChaptersPage />)} />
          <Route path="/questions" element={withLayout(<QuestionsPage />)} />
          <Route path="/learning/setup" element={withLayout(<LearningSetupPage />)} />
          <Route path="/learning/session/:sessionId" element={withLayout(<LearningSessionPage />)} />
          <Route path="/learning/results/:sessionId" element={withLayout(<LearningResultsPage />)} />
          <Route path="/exam/setup" element={withLayout(<RealExamSetupPage />)} />
          <Route path="/exam/instructions" element={withLayout(<RealExamInstructionsPage />)} />
          {/* Real Exam take page intentionally uses full-screen isolated exam portal (no sidebar) */}
          <Route
            path="/exam/take/:examId"
            element={
              <ProtectedRoute>
                <RealExamTakePage />
              </ProtectedRoute>
            }
          />
          <Route path="/exam/results/:examId" element={withLayout(<RealExamResultsPage />)} />
          <Route path="/history" element={withLayout(<ExamHistoryPage />)} />
          <Route path="/profile" element={withLayout(<ProfilePage />)} />
          <Route path="/admin" element={withLayout(<AdminDashboardPage />, true)} />
          <Route path="/admin/extraction" element={withLayout(<AdminExtractionPage />, true)} />
          <Route path="/admin/questions" element={withLayout(<AdminQuestionsPage />, true)} />
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </AuthProvider>
);

export default App;
