import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const ProtectedRoute: React.FC<{
  children: React.ReactNode;
  requireAdmin?: boolean;
}> = ({ children, requireAdmin = false }) => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f5f9]">
        <div className="flex items-center gap-3 text-navy-800">
          <Loader2 className="w-6 h-6 animate-spin" />
          <span className="font-medium">Loading...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireAdmin && user.role !== 'admin') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f5f9] p-6">
        <div className="bg-white rounded-2xl shadow-sm border border-red-200 max-w-md w-full p-8 text-center">
          <h1 className="text-xl font-bold text-red-700 mb-2">Access Denied</h1>
          <p className="text-slate-600 text-sm mb-4">
            This section is restricted to authorized administrators only.
          </p>
          <a
            href="/dashboard"
            className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-navy-800 text-white text-sm font-medium hover:bg-navy-700"
          >
            Return to Dashboard
          </a>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
