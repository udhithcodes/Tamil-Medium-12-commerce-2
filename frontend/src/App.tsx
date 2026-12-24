import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ChaptersPage } from './pages/ChaptersPage';
import { LearningSetupPage } from './pages/LearningSetupPage';
import { LearningSessionPage } from './pages/LearningSessionPage';
import { LearningResultsPage } from './pages/LearningResultsPage';
import { RealExamSetupPage } from './pages/RealExamSetupPage';
import { RealExamInstructionsPage } from './pages/RealExamInstructionsPage';
import { RealExamTakePage } from './pages/RealExamTakePage';
import { RealExamResultsPage } from './pages/RealExamResultsPage';
import { ExamHistoryPage } from './pages/ExamHistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminExtractionPage } from './pages/AdminExtractionPage';
import { AdminQuestionsPage } from './pages/AdminQuestionsPage';

const withLayout = (node: React.ReactNode, requireAdmin = false) => (
  <ProtectedRoute requireAdmin={requireAdmin}>
    <AppLayout>{node}</AppLayout>
  </ProtectedRoute>
);

export const App: React.FC = () => (
  <AuthProvider>
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={withLayout(<DashboardPage />)} />
        <Route path="/chapters" element={withLayout(<ChaptersPage />)} />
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
    </BrowserRouter>
  </AuthProvider>
);

export default App;
