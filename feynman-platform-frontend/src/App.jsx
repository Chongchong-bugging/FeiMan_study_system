import { lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
const SyncCenterPage = lazy(() => import('./pages/SyncCenterPage.jsx'));
const TrainingPage = lazy(() => import('./pages/TrainingPage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const KnowledgePointFormPage = lazy(() => import('./pages/KnowledgePointFormPage.jsx'));
const KnowledgePointDetailPage = lazy(() => import('./pages/KnowledgePointDetailPage.jsx'));
const LoginPage = lazy(() => import('./pages/LoginPage.jsx'));
const RegisterPage = lazy(() => import('./pages/RegisterPage.jsx'));
const FeynmanRecordPage = lazy(() => import('./pages/FeynmanRecordPage.jsx'));
const QuizPage = lazy(() => import('./pages/QuizPage.jsx'));
const KnowledgeBasePage = lazy(() => import('./pages/KnowledgeBasePage.jsx'));
const AgentPage = lazy(() => import('./pages/AgentPage.jsx'));
const GraphPage = lazy(() => import('./pages/GraphPage.jsx'));
const ThreeJSPage = lazy(() => import('./pages/ThreeJSPage.jsx'));
const KnowledgeUniversePage = lazy(() => import('./pages/KnowledgeUniversePage.jsx'));
const AccountPage = lazy(() => import('./pages/AccountPage.jsx'));

function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route element={<ProtectedRoute />}>
          <Route index element={<DashboardPage />} />
          <Route path="kp/new" element={<KnowledgePointFormPage />} />
          <Route path="kp/edit/:id" element={<KnowledgePointFormPage />} />
          <Route path="kp/:id" element={<KnowledgePointDetailPage />} />
          <Route path="feynman/:id" element={<FeynmanRecordPage />} />
          <Route path="quiz/:id" element={<QuizPage />} />
          <Route path="knowledge-base" element={<KnowledgeBasePage />} />
          <Route path="sync" element={<SyncCenterPage />} />
          <Route path="training" element={<TrainingPage />} />
          <Route path="training/:id" element={<TrainingPage />} />
          <Route path="agent" element={<AgentPage />} />
          <Route path="graph" element={<GraphPage />} />
          <Route path="3d-world" element={<ThreeJSPage />} />
          <Route path="knowledge-universe" element={<KnowledgeUniversePage />} />
          <Route path="account" element={<AccountPage />} />
        </Route>
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
