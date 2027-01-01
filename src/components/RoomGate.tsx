import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { ROOM_DEFINITIONS, type RoomId, useRoleRooms } from '../lib/rooms.ts';
import { Card, GhostButton, PrimaryButton } from './DesignSystem.tsx';
import { useTheme } from '../context/ThemeContext.tsx';

interface RoomGateProps {
  room: RoomId;
  children: React.ReactNode;
}

/**
 * Keeps hidden role features safely inside Rooms (never deleted).
 * When active (or activated via Me > Rooms), renders the real screen unchanged.
 */
export const RoomGate: React.FC<RoomGateProps> = ({ room, children }) => {
  const navigate = useNavigate();
  const { theme: c } = useTheme();
  const { isActive, setActive } = useRoleRooms();

  if (isActive(room)) {
    return <>{children}</>;
  }

  const meta = ROOM_DEFINITIONS[room];
  return (
    <div className="max-w-md mx-auto py-12 px-2 space-y-4">
      <div className="space-y-1.5">
        <Lock className="w-6 h-6" style={{ color: c.grey }} />
        <h1 className="text-[28px] leading-[34px] font-bold tracking-[-0.03em]" style={{ color: c.text }}>
          {meta.label} is hidden
        </h1>
        <p className="text-[15px] leading-[21px]" style={{ color: c.grey }}>
          Add it below or anytime in Me &gt; Rooms.
        </p>
      </div>
      <div className="flex flex-col gap-2 pt-2">
        <PrimaryButton fullWidth onClick={() => setActive(room, true)}>
          Add {meta.label}
        </PrimaryButton>
        <GhostButton fullWidth compact onClick={() => navigate('/me')}>
          Open Rooms
        </GhostButton>
      </div>
    </div>
  );
};

export default RoomGate;
