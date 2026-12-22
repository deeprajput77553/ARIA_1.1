import { AnimatedIcon } from './AnimatedIcon';
import type { AnimatedIconProps } from './types';

export interface AgentIconProps extends AnimatedIconProps {}

export function AgentIcon(props: AgentIconProps) {
    return (
        <AnimatedIcon
            {...props}
            iconName="agent"
            markup={"<g class=\"ag-s\"><path d=\"M12 2.5 20 7v10l-8 4.5L4 17V7z\"/><circle class=\"fc\" cx=\"12\" cy=\"2.5\" r=\"1\"/><circle class=\"fc\" cx=\"20\" cy=\"7\" r=\"1\"/><circle class=\"fc\" cx=\"20\" cy=\"17\" r=\"1\"/><circle class=\"fc\" cx=\"12\" cy=\"21.5\" r=\"1\"/><circle class=\"fc\" cx=\"4\" cy=\"17\" r=\"1\"/><circle class=\"fc\" cx=\"4\" cy=\"7\" r=\"1\"/></g><circle class=\"ag-r ac\" pathLength=\"6\" style=\"stroke-dasharray:.65 .35\" cx=\"12\" cy=\"12\" r=\"5.6\"/><circle class=\"ag-c fa\" cx=\"12\" cy=\"12\" r=\"2.6\"/>"}
        />
    );
}
