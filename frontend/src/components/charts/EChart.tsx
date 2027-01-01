"use client";

import dynamic from "next/dynamic";
import * as echarts from "echarts/core";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "echarts";

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  CanvasRenderer,
]);

const ReactEChartsCore = dynamic(() => import("echarts-for-react/lib/core"), {
  ssr: false,
});

interface EChartProps {
  option: EChartsOption;
  height?: number;
  className?: string;
}

/** 蓝色单色阶优先：主色、浅蓝、灰蓝；语义色只在状态图表里显式传入 */
const DEFAULT_PALETTE = [
  "#3E72BE",
  "#6E9BD4",
  "#A9C8E8",
  "#2B527F",
  "#86AEDB",
  "#5B8AC9",
  "#C4463E",
];

const DEFAULT_TOOLTIP = {
  backgroundColor: "#FFFFFF",
  borderColor: "#E1EAF6",
  borderWidth: 1,
  padding: [8, 12],
  textStyle: { color: "#2C3E50", fontSize: 12 },
  extraCssText: "box-shadow: 0 6px 18px -10px rgba(43,82,127,0.22); border-radius: 10px;",
};

export default function EChart({ option, height = 220, className }: EChartProps) {
  const tooltip =
    option.tooltip && typeof option.tooltip === "object" && !Array.isArray(option.tooltip)
      ? { ...DEFAULT_TOOLTIP, ...option.tooltip }
      : option.tooltip ?? DEFAULT_TOOLTIP;

  const mergedOption: EChartsOption = {
    color: DEFAULT_PALETTE,
    textStyle: { color: "#5B7496", fontSize: 12 },
    animationDuration: 480,
    animationEasing: "cubicOut",
    ...option,
    tooltip,
  };

  return (
    <div className={className}>
      <ReactEChartsCore
        echarts={echarts}
        option={mergedOption}
        style={{ height }}
        notMerge
        opts={{ renderer: "canvas" }}
      />
    </div>
  );
}
