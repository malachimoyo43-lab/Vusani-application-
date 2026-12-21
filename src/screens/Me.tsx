import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Row, Screen } from '../components/CleanUI.tsx';
import { useTheme } from '../context/ThemeContext.tsx';
import { apiFetch, isBackendUnavailableError } from '../lib/api.ts';
import { getPickedFeatures, subscribeSettings, type AppFeatureId } from '../lib/settings.ts';

const EXTRA_LINKS: Array<{ id: AppFeatureId; title: string; path: string }> = [
  { id: 'ai-partner', title: 'AI Partner', path: '/ai' },
  { id: 'marketplace', title: 'Marketplace', path: '/market' },
  { id: 'planner', title: 'My Day', path: '/planner' },
  { id: 'studios', title: 'Studios', path: '/studios' },
  { id: 'mukando', title: 'Safe Mukando', path: '/ecosystem' },
  { id: 'markets', title: 'Markets', path: '/markets' },
  { id: 'call-vusani', title: 'Call Vusani', path: '/call' },
];

export const MeScreen: React.FC = () => {
  const navigate = useNavigate();
  const { theme: c } = useTheme();
  const [balance, setBalance] = useState(0);
  const [picked, setPicked] = useState<AppFeatureId[]>(() => getPickedFeatures());

  useEffect(() => {
    return subscribeSettings(() => setPicked(getPickedFeatures()));
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ realBalanceUsd: number }>('/api/wallet')
      .then((data) => {
        if (active) setBalance(Number(data?.realBalanceUsd || 0));
      })
      .catch((err) => {
        if (!isBackendUnavailableError(err)) {
          // Keep $0 cleanly if unauthenticated or offline
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const balanceLabel =
    balance === 0 ? '$0' : `$${balance % 1 === 0 ? balance.toFixed(0) : balance.toFixed(2)}`;

  const extraTools = EXTRA_LINKS.filter((item) => picked.includes(item.id));

  return (
    <Screen title="Me">
      <div className="flex flex-col">
        <Row title="Wallet" right={balanceLabel} onPress={() => navigate('/wallet')} />
        <Row title="My jobs" onPress={() => navigate('/jobs')} />
        <Row title="Settings" onPress={() => navigate('/settings')} />
        <Row title="Profile" onPress={() => navigate('/profile')} />
      </div>

      {extraTools.length > 0 && (
        <div className="pt-4 flex flex-col">
          <p className="text-[14px] leading-[20px] mb-1" style={{ color: c.grey }}>
            More tools
          </p>
          {extraTools.map((tool) => (
            <Row key={tool.id} title={tool.title} onPress={() => navigate(tool.path)} />
          ))}
        </div>
      )}
    </Screen>
  );
};

export default MeScreen;
