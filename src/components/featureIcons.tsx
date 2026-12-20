import React from 'react';
import {
  BookOpen,
  Briefcase,
  BriefcaseBusiness,
  Calendar,
  MessageSquare,
  Phone,
  ShoppingBag,
  TrendingUp,
  Users,
  Video,
  Wallet,
  LineChart,
} from 'lucide-react';
import type { AppFeatureId } from '../lib/settings.ts';

export const FEATURE_ICON_MAP: Record<AppFeatureId, React.ComponentType<{ className?: string }>> = {
  'ai-partner': MessageSquare,
  'call-vusani': Phone,
  marketplace: ShoppingBag,
  reels: Video,
  tutorials: BookOpen,
  wallet: Wallet,
  planner: Calendar,
  studios: Briefcase,
  finance: LineChart,
  jobs: BriefcaseBusiness,
  mukando: Users,
  markets: TrendingUp,
};

export const FeatureIcon: React.FC<{ id: AppFeatureId; className?: string }> = ({ id, className }) => {
  const Icon = FEATURE_ICON_MAP[id];
  return <Icon className={className} />;
};
