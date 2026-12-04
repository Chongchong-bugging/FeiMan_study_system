import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './styles/innovations.css';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import './index.css';
import './styles/workspace.css';
import AppExperience from './components/AppExperience.jsx';
import { OfflineProvider } from './context/OfflineContext.jsx';
import './styles/app-experience.css';
import './styles/ambient.css';
import './styles/account.css';
import './styles/titlebar.css';
import './styles/scrollbar.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <OfflineProvider>
        <App />
        <AppExperience />
        </OfflineProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
