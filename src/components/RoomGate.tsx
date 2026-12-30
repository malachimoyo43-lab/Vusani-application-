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
    <div className="max-w-md mx-auto py-10 px-2">
      <Card className="text-center space-y-3 py-8">
        <span
          className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
          style={{ backgroundColor: `${c.primary}16`, color: c.primary }}
        >
          <Lock className="w-5 h-5" />
        </span>
        <h1 className="text-[18px] font-semibold" style={{ color: c.text }}>
          {meta.label} is hidden
        </h1>
        <p className="text-[13.5px]" style={{ color: c.grey }}>
          Activate it below or anytime in Me &gt; Rooms.
        </p>
        <div className="flex flex-col gap-2 pt-2">
          <PrimaryButton fullWidth onClick={() => setActive(room, true)}>
            Activate {meta.label}
          </PrimaryButton>
          <GhostButton fullWidth compact onClick={() => navigate('/me')}>
            Open Rooms
          </GhostButton>
        </div>
      </Card>
    </div>
  );
};

export default RoomGate;
