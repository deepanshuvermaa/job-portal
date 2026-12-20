import React from 'react';
import { useParams } from 'react-router-dom';
import { REPORT_REASONS } from '../features/reports/api';
import { ReportPage } from '../features/reports/components/ReportPage';

export const ReportUser: React.FC = () => {
  const { userId = '' } = useParams<{ userId: string }>();
  return <ReportPage target={{ kind: 'user', userId }} reasons={[...REPORT_REASONS]} />;
};
