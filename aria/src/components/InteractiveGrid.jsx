import { useEffect, useRef } from 'react';

const InteractiveGrid = ({ accentColor = '#ff3e3e' }) => {
    const canvasRef = useRef(null);
    const ripplesRef = useRef([]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        let animationId;
        let width = (canvas.width = window.innerWidth);
        let height = (canvas.height = window.innerHeight);

        const handleResize = () => {
            width = canvas.width = window.innerWidth;
            height = canvas.height = window.innerHeight;
        };
        window.addEventListener('resize', handleResize);

        const handleClick = (e) => {
            ripplesRef.current.push({
                x: e.clientX,
                y: e.clientY,
                radius: 0,
                maxRadius: Math.max(width, height) * 1.2,
                speed: 8,
                width: 120,
                opacity: 0.8,
                decay: 0.012,
            });
        };
        window.addEventListener('click', handleClick);

        const SPACING = 28;

        const draw = () => {
            ctx.clearRect(0, 0, width, height);

            ripplesRef.current = ripplesRef.current
                .map((ripple) => {
                    ripple.radius += ripple.speed;
                    ripple.opacity -= ripple.decay;
                    return ripple;
                })
                .filter((ripple) => ripple.opacity > 0 && ripple.radius < ripple.maxRadius);

            const ripples = ripplesRef.current;
            ctx.fillStyle = 'rgba(40, 40, 40, 0.4)';
            ctx.beginPath();

            const influencedDots = [];

            for (let x = SPACING / 2; x < width; x += SPACING) {
                for (let y = SPACING / 2; y < height; y += SPACING) {
                    let hasInfluence = false;
                    let totalRippleGlow = 0;

                    for (let i = 0; i < ripples.length; i++) {
                        const ripple = ripples[i];
                        const dx = x - ripple.x;
                        const dy = y - ripple.y;
                        const dist = Math.sqrt(dx * dx + dy * dy);

                        if (dist > ripple.radius - ripple.width && dist < ripple.radius + ripple.width) {
                            const diff = Math.abs(dist - ripple.radius);
                            const factor = 1 - diff / ripple.width;
                            totalRippleGlow += factor * ripple.opacity;
                            hasInfluence = true;
                        }
                    }

                    if (hasInfluence) {
                        influencedDots.push({ x, y, rippleGlow: Math.min(1, totalRippleGlow) });
                    } else {
                        ctx.rect(x - 0.75, y - 0.75, 1.5, 1.5);
                    }
                }
            }

            ctx.fill();

            influencedDots.forEach((dot) => {
                const glow = dot.rippleGlow;
                const radius = 1 + glow * 1.5;
                ctx.beginPath();
                if (glow > 0.05) {
                    ctx.fillStyle = accentColor;
                    ctx.shadowBlur = glow * 8;
                    ctx.shadowColor = accentColor;
                    ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.shadowBlur = 0;
                } else {
                    ctx.fillStyle = 'rgba(144, 144, 144, 0.4)';
                    ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
                    ctx.fill();
                }
            });

            animationId = requestAnimationFrame(draw);
        };

        draw();

        return () => {
            cancelAnimationFrame(animationId);
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('click', handleClick);
        };
    }, [accentColor]);

    return (
        <canvas
            ref={canvasRef}
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 0,
                pointerEvents: 'none',
                width: '100%',
                height: '100%',
            }}
        />
    );
};

export default InteractiveGrid;
