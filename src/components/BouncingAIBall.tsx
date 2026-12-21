import React from 'react';
import { motion } from 'motion/react';

export interface BouncingAIBallProps {
  onPress: () => void;
  size?: number;
  label?: string;
}

export const BouncingAIBall: React.FC<BouncingAIBallProps> = ({
  onPress,
  size = 112,
  label = 'Open AI Partner',
}) => {
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={label}
      className="relative flex flex-col items-center justify-end bg-transparent border-0 p-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]/60 rounded-full select-none"
      style={{
        width: size + 16,
        height: size + 30,
      }}
    >
      {/* Bouncing 3D green sphere */}
      <motion.div
        animate={{ y: [0, -18, 0], scaleX: [1.03, 0.98, 1.03], scaleY: [0.96, 1.02, 0.96] }}
        transition={{
          duration: 1.5,
          repeat: Infinity,
          ease: [0.42, 0, 0.58, 1],
        }}
        whileTap={{ scale: 0.9 }}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          position: 'relative',
          background:
            'radial-gradient(circle at 32% 28%, #86EFAC 0%, #22C55E 28%, #16A34A 62%, #064E3B 100%)',
          boxShadow:
            'inset -10px -14px 24px rgba(2, 44, 34, 0.48), inset 8px 10px 20px rgba(220, 252, 231, 0.35)',
        }}
      >
        {/* Specular highlight */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '14%',
            left: '20%',
            width: '30%',
            height: '17%',
            borderRadius: '50%',
            background: 'rgba(255, 255, 255, 0.55)',
            transform: 'rotate(-26deg)',
            filter: 'blur(2px)',
          }}
        />
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '29%',
            left: '16%',
            width: '9%',
            height: '9%',
            borderRadius: '50%',
            background: 'rgba(255, 255, 255, 0.42)',
            filter: 'blur(1px)',
          }}
        />

        {/* Two friendly eyes */}
        <div
          aria-hidden="true"
          className="flex items-center justify-center"
          style={{
            position: 'absolute',
            top: '44%',
            left: 0,
            right: 0,
            gap: Math.round(size * 0.16),
          }}
        >
          {[0, 1].map((eye) => (
            <motion.span
              key={eye}
              animate={{ scaleY: [1, 1, 0.12, 1, 1] }}
              transition={{
                duration: 4.2,
                repeat: Infinity,
                times: [0, 0.46, 0.5, 0.54, 1],
                ease: 'easeInOut',
              }}
              style={{
                width: Math.round(size * 0.13),
                height: Math.round(size * 0.17),
                borderRadius: '999px',
                backgroundColor: '#052E16',
                position: 'relative',
                display: 'inline-block',
                boxShadow: 'inset 0 -2px 3px rgba(255,255,255,0.12)',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  top: '18%',
                  left: '22%',
                  width: '32%',
                  height: '32%',
                  borderRadius: '50%',
                  backgroundColor: '#FFFFFF',
                }}
              />
            </motion.span>
          ))}
        </div>
      </motion.div>

      {/* Dynamic shadow that shrinks when the ball rises */}
      <motion.div
        aria-hidden="true"
        animate={{
          scaleX: [1.05, 0.58, 1.05],
          opacity: [0.34, 0.13, 0.34],
        }}
        transition={{
          duration: 1.5,
          repeat: Infinity,
          ease: [0.42, 0, 0.58, 1],
        }}
        style={{
          width: Math.round(size * 0.7),
          height: 12,
          marginTop: 6,
          borderRadius: '50%',
          backgroundColor: 'rgba(6, 78, 59, 0.55)',
          filter: 'blur(4px)',
        }}
      />
    </button>
  );
};

export default BouncingAIBall;
