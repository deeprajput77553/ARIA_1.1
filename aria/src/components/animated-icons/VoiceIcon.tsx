import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface VoiceIconProps extends AnimatedIconProps {}

export function VoiceIcon(props: VoiceIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="voice"
            markup={"<g class=\"wv\"><path d=\"M4 10v4\"/><path style=\"--d:.1s\" d=\"M8 6v12\"/><path class=\"ac\" style=\"--d:.2s\" d=\"M12 3v18\"/><path style=\"--d:.3s\" d=\"M16 7v10\"/><path style=\"--d:.4s\" d=\"M20 10v4\"/></g>"}
        />
    );
}
