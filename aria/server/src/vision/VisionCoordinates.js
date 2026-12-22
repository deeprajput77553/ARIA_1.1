export function toScreenOcrElements(elements, captureRecord, { resized = false } = {}) {
    const scale = resized && captureRecord?.vlmWidth
        ? (captureRecord.width || captureRecord.vlmWidth) / captureRecord.vlmWidth
        : 1;
    return (Array.isArray(elements) ? elements : []).map(element => ({
        ...element,
        x: Math.round((Number(element.x) || 0) * scale + (captureRecord?.x || 0)),
        y: Math.round((Number(element.y) || 0) * scale + (captureRecord?.y || 0)),
        width: Math.round((Number(element.width) || 0) * scale),
        height: Math.round((Number(element.height) || 0) * scale),
    }));
}
