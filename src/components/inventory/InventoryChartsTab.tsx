import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart as RechartsPieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Gauge, Package, PieChart, Wrench } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  equipmentDepreciatedValue,
  equipmentPurchaseValue,
  formatCurrencyBRL,
  itemStockValue,
  type InventoryItem,
} from "@/lib/inventory";

// Mesma paleta dos gráficos do Financeiro.
const CHART_COLORS = [
  "hsl(var(--primary))",
  "hsl(220 40% 18%)",
  "hsl(217 60% 38%)",
  "hsl(213 94% 68%)",
  "hsl(220 14% 52%)",
  "hsl(160 60% 40%)",
  "hsl(214 25% 78%)",
];

const tooltipStyle = {
  borderRadius: "8px",
  border: "1px solid #e2e8f0",
  boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
};

const currencyTick = (value: number) =>
  value >= 1000
    ? `R$ ${(value / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k`
    : `R$ ${value.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;

const truncate = (label: string, max = 26) =>
  label.length > max ? `${label.slice(0, max - 1)}…` : label;

function ChartCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof BarChart3;
  children: React.ReactNode;
}) {
  return (
    <Card className="border-border shadow-sm min-w-0">
      <CardHeader className="py-4">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Icon className="w-4 h-4 text-foreground" />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="pb-4">{children}</CardContent>
    </Card>
  );
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="h-[220px] flex items-center justify-center text-xs text-muted-foreground text-center">
      {message}
    </div>
  );
}

export function InventoryChartsTab({
  consumables,
  equipment,
  loading,
}: {
  consumables: InventoryItem[];
  equipment: InventoryItem[];
  loading: boolean;
}) {
  const counted = useMemo(
    () => consumables.filter((item) => item.count_status !== "a_contar"),
    [consumables]
  );

  const categoryData = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of counted) {
      totals.set(item.category, (totals.get(item.category) || 0) + itemStockValue(item));
    }
    const grand = [...totals.values()].reduce((sum, value) => sum + value, 0);
    return [...totals.entries()]
      .map(([label, value], index) => ({
        label,
        value: Math.round(value * 100) / 100,
        percent: grand > 0 ? (value / grand) * 100 : 0,
        color: CHART_COLORS[index % CHART_COLORS.length],
      }))
      .filter((entry) => entry.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [counted]);

  const topConsumables = useMemo(
    () =>
      counted
        .map((item) => ({
          name: truncate(item.name),
          fullName: item.brand ? `${item.name} • ${item.brand}` : item.name,
          valor: itemStockValue(item),
        }))
        .filter((entry) => entry.valor > 0)
        .sort((a, b) => b.valor - a.valor)
        .slice(0, 10),
    [counted]
  );

  const equipmentByValue = useMemo(
    () =>
      equipment
        .map((item) => ({
          name: truncate(item.name),
          fullName: item.brand ? `${item.name} • ${item.brand}` : item.name,
          valor: equipmentPurchaseValue(item),
        }))
        .sort((a, b) => b.valor - a.valor),
    [equipment]
  );

  const purchaseVsDepreciated = useMemo(
    () =>
      equipment
        .map((item) => ({
          name: truncate(item.name, 22),
          fullName: item.brand ? `${item.name} • ${item.brand}` : item.name,
          compra: equipmentPurchaseValue(item),
          depreciado: equipmentDepreciatedValue(item),
        }))
        .sort((a, b) => b.compra - a.compra),
    [equipment]
  );

  const cartridges = useMemo(
    () =>
      counted
        .filter((item) => item.category === "Agulhas & Cartuchos")
        .map((item) => {
          const code =
            item.name.match(/(\d{3,5}(?:RL|RS|MR)|\d+RL|\d+MR)/i)?.[1] ||
            item.name.split(" ").pop() ||
            item.name;
          return {
            name: code.toUpperCase(),
            fullName: item.brand ? `${item.name} • ${item.brand}` : item.name,
            quantidade: Number(item.quantity) || 0,
          };
        })
        .sort((a, b) => b.quantidade - a.quantidade),
    [counted]
  );

  const openContainers = useMemo(
    () =>
      counted
        .filter(
          (item) =>
            item.percent_remaining !== null &&
            item.percent_remaining !== undefined &&
            Number(item.percent_remaining) < 100
        )
        .map((item) => ({
          name: truncate(item.name),
          fullName: item.brand ? `${item.name} • ${item.brand}` : item.name,
          percentual: Number(item.percent_remaining),
        }))
        .sort((a, b) => a.percentual - b.percentual),
    [counted]
  );

  if (loading) {
    return (
      <div className="bg-card rounded-xl border p-8 text-center text-sm text-muted-foreground">
        Carregando gráficos...
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <ChartCard title="Consumíveis por categoria (R$)" icon={PieChart}>
        {categoryData.length === 0 ? (
          <EmptyChart message="Sem consumíveis com valor em estoque" />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPieChart>
                  <Pie
                    data={categoryData}
                    dataKey="value"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius="52%"
                    outerRadius="82%"
                    paddingAngle={2}
                  >
                    {categoryData.map((entry) => (
                      <Cell key={entry.label} fill={entry.color} stroke="transparent" />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    itemStyle={{ fontSize: "13px", fontWeight: "600" }}
                    formatter={(value: number, name: string, item: any) => [
                      `${formatCurrencyBRL(value)} (${(item?.payload?.percent ?? 0).toFixed(1)}%)`,
                      name,
                    ]}
                  />
                </RechartsPieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-2.5">
              {categoryData.map((entry) => (
                <div
                  key={entry.label}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: entry.color }}
                    />
                    <span className="text-xs font-medium truncate">{entry.label}</span>
                  </div>
                  <span className="text-xs font-semibold whitespace-nowrap">
                    {formatCurrencyBRL(entry.value)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </ChartCard>

      <ChartCard title="Top consumíveis por valor (R$)" icon={Package}>
        {topConsumables.length === 0 ? (
          <EmptyChart message="Sem consumíveis com valor em estoque" />
        ) : (
          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topConsumables}
                layout="vertical"
                margin={{ top: 5, right: 16, left: 8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" fontSize={11} tickLine={false} axisLine={false} tickFormatter={currencyTick} />
                <YAxis type="category" dataKey="name" width={118} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "rgba(0,0,0,0.05)" }}
                  contentStyle={tooltipStyle}
                  itemStyle={{ fontSize: "13px", fontWeight: "600" }}
                  labelStyle={{ fontSize: "12px", color: "#64748b" }}
                  labelFormatter={(_label, payload: any) => payload?.[0]?.payload?.fullName || _label}
                  formatter={(value: number) => [formatCurrencyBRL(value), "Valor em estoque"]}
                />
                <Bar dataKey="valor" radius={[0, 4, 4, 0]} maxBarSize={22}>
                  {topConsumables.map((entry, index) => (
                    <Cell key={entry.fullName} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      <ChartCard title="Equipamentos por valor de compra (R$)" icon={Wrench}>
        {equipmentByValue.length === 0 ? (
          <EmptyChart message="Nenhum equipamento registrado" />
        ) : (
          <div
            className="w-full"
            style={{ height: Math.max(320, equipmentByValue.length * 28) }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={equipmentByValue}
                layout="vertical"
                margin={{ top: 5, right: 16, left: 8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" fontSize={11} tickLine={false} axisLine={false} tickFormatter={currencyTick} />
                <YAxis type="category" dataKey="name" width={118} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "rgba(0,0,0,0.05)" }}
                  contentStyle={tooltipStyle}
                  itemStyle={{ fontSize: "13px", fontWeight: "600" }}
                  labelStyle={{ fontSize: "12px", color: "#64748b" }}
                  labelFormatter={(_label, payload: any) => payload?.[0]?.payload?.fullName || _label}
                  formatter={(value: number) => [formatCurrencyBRL(value), "Valor de compra"]}
                />
                <Bar dataKey="valor" radius={[0, 4, 4, 0]} maxBarSize={20}>
                  {equipmentByValue.map((entry, index) => (
                    <Cell key={entry.fullName} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      <ChartCard title="Compra × depreciado (R$)" icon={BarChart3}>
        {purchaseVsDepreciated.length === 0 ? (
          <EmptyChart message="Nenhum equipamento registrado" />
        ) : (
          <div
            className="w-full"
            style={{ height: Math.max(360, purchaseVsDepreciated.length * 34) }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={purchaseVsDepreciated}
                layout="vertical"
                margin={{ top: 5, right: 16, left: 8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" fontSize={11} tickLine={false} axisLine={false} tickFormatter={currencyTick} />
                <YAxis type="category" dataKey="name" width={104} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "rgba(0,0,0,0.05)" }}
                  contentStyle={tooltipStyle}
                  itemStyle={{ fontSize: "13px", fontWeight: "600" }}
                  labelStyle={{ fontSize: "12px", color: "#64748b" }}
                  labelFormatter={(_label, payload: any) => payload?.[0]?.payload?.fullName || _label}
                  formatter={(value: number, name: string) => [formatCurrencyBRL(value), name]}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="compra" name="Compra" fill="hsl(220 40% 18%)" radius={[0, 4, 4, 0]} maxBarSize={12} />
                <Bar dataKey="depreciado" name="Depreciado" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]} maxBarSize={12} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      <ChartCard title="Cartuchos por numeração (un)" icon={Package}>
        {cartridges.length === 0 ? (
          <EmptyChart message="Nenhum cartucho registrado" />
        ) : (
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cartridges} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" fontSize={11} tickLine={false} axisLine={false} interval={0} angle={-25} textAnchor="end" height={48} />
                <YAxis fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  cursor={{ fill: "rgba(0,0,0,0.05)" }}
                  contentStyle={tooltipStyle}
                  itemStyle={{ fontSize: "13px", fontWeight: "600" }}
                  labelStyle={{ fontSize: "12px", color: "#64748b" }}
                  labelFormatter={(_label, payload: any) => payload?.[0]?.payload?.fullName || _label}
                  formatter={(value: number) => [`${value.toLocaleString("pt-BR")} un`, "Quantidade"]}
                />
                <Bar dataKey="quantidade" radius={[4, 4, 0, 0]} maxBarSize={48}>
                  {cartridges.map((entry, index) => (
                    <Cell key={entry.fullName} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      <ChartCard title="Frascos abertos — % restante" icon={Gauge}>
        {openContainers.length === 0 ? (
          <EmptyChart message="Nenhum frasco aberto com percentual registrado" />
        ) : (
          <div
            className="w-full"
            style={{ height: Math.max(300, openContainers.length * 32) }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={openContainers}
                layout="vertical"
                margin={{ top: 5, right: 16, left: 8, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => `${value}%`}
                />
                <YAxis type="category" dataKey="name" width={118} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "rgba(0,0,0,0.05)" }}
                  contentStyle={tooltipStyle}
                  itemStyle={{ fontSize: "13px", fontWeight: "600" }}
                  labelStyle={{ fontSize: "12px", color: "#64748b" }}
                  labelFormatter={(_label, payload: any) => payload?.[0]?.payload?.fullName || _label}
                  formatter={(value: number) => [
                    `${value.toLocaleString("pt-BR")}%`,
                    "Restante",
                  ]}
                />
                <Bar dataKey="percentual" radius={[0, 4, 4, 0]} maxBarSize={20}>
                  {openContainers.map((entry, index) => (
                    <Cell key={entry.fullName} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
