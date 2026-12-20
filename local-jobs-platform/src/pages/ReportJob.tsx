import React from 'react';
import { useParams } from 'react-router-dom';
import { JOB_REPORT_REASONS } from '../features/reports/api';
import { ReportPage } from '../features/reports/components/ReportPage';

export const ReportJob: React.FC = () => {
  const { jobId = '' } = useParams<{ jobId: string }>();
  return <ReportPage target={{ kind: 'job', jobId }} reasons={JOB_REPORT_REASONS} />;
};
