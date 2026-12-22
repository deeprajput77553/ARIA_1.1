import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface AnalyzeIconProps extends AnimatedIconProps {}

export function AnalyzeIcon(props: AnalyzeIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="analyze"
            markup={"<circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"4.5\" style=\"opacity:.45\"/><g class=\"rd-g\" style=\"transform-box:view-box;transform-origin:50% 50%\"><path style=\"fill:var(--a2);stroke:none;opacity:.28\" d=\"M12 12V3a9 9 0 0 0-6.4 2.6z\"/><path class=\"ac\" d=\"M12 12V3\"/></g><circle class=\"rd-p fa\" style=\"--d:.31s\" cx=\"16.5\" cy=\"9\" r=\"1.1\"/><circle class=\"rd-p fa\" style=\"--d:1.3s\" cx=\"8\" cy=\"15\" r=\"1.1\"/>"}
        />
    );
}
