import React from 'react';
import type { ProfileCompletion, ProfileKind } from '../api';
import { NextStepCard } from './NextStepCard';

/**
 * Dashboard mount: shows nothing until the profile has loaded, and nothing once it is complete.
 * Pass the server's `completion` from the profile query the dashboard already runs. Its action is
 * secondary because each dashboard already has one primary action (find jobs, post a job).
 */
export const ProfileCompletionCard: React.FC<{ kind: ProfileKind; completion?: ProfileCompletion }> = ({ kind, completion }) =>
  completion && completion.missing.length > 0 ? <NextStepCard kind={kind} completion={completion} actionVariant="secondary" /> : null;
