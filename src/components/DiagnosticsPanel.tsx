import React from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, Wrench } from 'lucide-react';
import type { DiagnosticIssue, WorkspaceTab } from '../types/mod';

interface DiagnosticsPanelProps {
  issues: DiagnosticIssue[];
  weaponCount: number;
  onFixAll: () => void;
  onFixIssue: (issue: DiagnosticIssue) => void;
  onNavigateToWeapon: (weaponId: string, tab: WorkspaceTab) => void;
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  issues,
  weaponCount,
  onFixAll,
  onFixIssue,
  onNavigateToWeapon,
}) => {
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const fixableCount = issues.filter((i) => i.autoFixable).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#242936] pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#ECEFF4]">Diagnóstico &amp; Reparo</h1>
          <p className="mt-1 text-sm text-[#8C96A8]">
            Auditoria automática de <span className="font-mono text-[#B3BDCE]">mod.toml</span>,{' '}
            <span className="font-mono text-[#B3BDCE]">weapons.json</span>, sprites e rig <span className="font-mono text-[#B3BDCE]">MacroNode</span> do XML.
          </p>
        </div>

        {fixableCount > 0 && (
          <button
            type="button"
            onClick={onFixAll}
            className="inline-flex items-center gap-2 rounded-md bg-[#E05A47] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EB6B59] transition-colors"
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            Corrigir {fixableCount} problema(s) automaticamente
          </button>
        )}
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5">
          <div className="text-xs text-[#8C96A8]">Erros críticos</div>
          <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${errorCount > 0 ? 'text-[#EF4444]' : 'text-[#22C55E]'}`}>
            {errorCount}
          </div>
        </div>
        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5">
          <div className="text-xs text-[#8C96A8]">Avisos de compatibilidade</div>
          <div className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${warningCount > 0 ? 'text-[#F59E0B]' : 'text-[#ECEFF4]'}`}>
            {warningCount}
          </div>
        </div>
        <div className="rounded-lg border border-[#242936] bg-[#12151C] p-5">
          <div className="text-xs text-[#8C96A8]">Armas no pacote</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#ECEFF4]">{weaponCount}</div>
        </div>
      </div>

      {/* Issue list */}
      {issues.length === 0 ? (
        <div className="flex items-center gap-3 rounded-lg border border-[#22C55E]/30 bg-[#22C55E]/5 p-6 text-sm text-[#86EFAC]">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>Nenhum problema detectado. Seu pacote está validado e pronto para exportar.</span>
        </div>
      ) : (
        <div className="space-y-3">
          {issues.map((issue) => {
            const isError = issue.severity === 'error';
            const isWarn = issue.severity === 'warning';
            return (
              <div
                key={issue.id}
                className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[#242936] bg-[#12151C] p-5"
              >
                <div className="flex items-start gap-3 max-w-3xl">
                  {isError ? (
                    <ShieldAlert className="h-5 w-5 text-[#EF4444] shrink-0 mt-0.5" aria-hidden="true" />
                  ) : isWarn ? (
                    <AlertTriangle className="h-5 w-5 text-[#F59E0B] shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info className="h-5 w-5 text-[#38BDF8] shrink-0 mt-0.5" aria-hidden="true" />
                  )}

                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#8C96A8]">
                      <span
                        className={`font-semibold ${
                          isError ? 'text-[#EF4444]' : isWarn ? 'text-[#F59E0B]' : 'text-[#38BDF8]'
                        }`}
                      >
                        {isError ? 'Erro' : isWarn ? 'Aviso' : 'Dica'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{issue.scope}</span>
                      {issue.weaponName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{issue.weaponName}</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-display text-sm font-semibold text-[#ECEFF4]">{issue.title}</h3>
                    <p className="text-xs text-[#9CA3AF] leading-relaxed">{issue.detail}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {issue.autoFixable && (
                    <button
                      type="button"
                      onClick={() => onFixIssue(issue)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#1D222D] border border-[#323A4C] px-3 py-1.5 text-xs font-medium text-[#ECEFF4] hover:border-[#E05A47] transition-colors"
                    >
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      Corrigir
                    </button>
                  )}
                  {issue.weaponId && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigateToWeapon(issue.weaponId!, issue.scope === 'xml' ? 'model3d' : 'weapons')
                      }
                      className="rounded-md border border-[#242936] bg-[#0C0E12] px-3 py-1.5 text-xs font-medium text-[#B3BDCE] hover:text-white transition-colors"
                    >
                      Abrir arma
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
