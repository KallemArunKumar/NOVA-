
import React, { useRef, useEffect } from 'react';

interface AudioVisualizerProps {
  analyser: AnalyserNode | null;
  isActive: boolean;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({ analyser, isActive }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current || !analyser) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    let animationId: number;

    const draw = () => {
      animationId = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(dataArray);

      // Set dimensions
      const width = canvas.width;
      const height = canvas.height;
      const centerX = width / 2;
      const centerY = height / 2;
      const radius = Math.min(width, height) / 3.5;

      ctx.clearRect(0, 0, width, height);
      
      // Draw background glow
      const bgGlow = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, radius * 2);
      bgGlow.addColorStop(0, isActive ? 'rgba(59, 130, 246, 0.1)' : 'rgba(75, 85, 99, 0.05)');
      bgGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = bgGlow;
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius * 2, 0, Math.PI * 2);
      ctx.fill();

      // Draw frequency rings
      for (let i = 0; i < bufferLength; i += 4) {
        const value = dataArray[i];
        const barHeight = (value / 255) * radius * 0.8;
        const angle = (i / bufferLength) * Math.PI * 2;
        
        const x1 = centerX + Math.cos(angle) * radius;
        const y1 = centerY + Math.sin(angle) * radius;
        const x2 = centerX + Math.cos(angle) * (radius + barHeight);
        const y2 = centerY + Math.sin(angle) * (radius + barHeight);

        ctx.beginPath();
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        
        const opacity = isActive ? Math.max(0.2, value / 255) : 0.1;
        ctx.strokeStyle = isActive ? `rgba(59, 130, 246, ${opacity})` : `rgba(75, 85, 99, ${opacity})`;
        
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // Draw inner core
      const corePulse = 1 + (Math.sin(Date.now() / 200) * 0.05);
      const innerRadius = radius * 0.85 * (isActive ? corePulse : 1);
      
      const coreGradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, innerRadius);
      if (isActive) {
        coreGradient.addColorStop(0, '#60a5fa');
        coreGradient.addColorStop(0.5, '#3b82f6');
        coreGradient.addColorStop(1, '#1d4ed8');
      } else {
        coreGradient.addColorStop(0, '#4b5563');
        coreGradient.addColorStop(1, '#1f2937');
      }
      
      ctx.fillStyle = coreGradient;
      ctx.beginPath();
      ctx.arc(centerX, centerY, innerRadius, 0, Math.PI * 2);
      ctx.fill();

      // Inner core ring
      ctx.beginPath();
      ctx.arc(centerX, centerY, innerRadius, 0, Math.PI * 2);
      ctx.strokeStyle = isActive ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 2;
      ctx.stroke();
    };

    draw();
    return () => cancelAnimationFrame(animationId);
  }, [analyser, isActive]);

  return (
    <canvas 
      ref={canvasRef} 
      width={600} 
      height={600} 
      className="w-full max-w-[350px] aspect-square opacity-90 drop-shadow-[0_0_30px_rgba(37,99,235,0.2)]"
    />
  );
};
