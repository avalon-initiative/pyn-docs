{{- define "pyn-docs.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "pyn-docs.labels" -}}
app.kubernetes.io/name: {{ include "pyn-docs.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{- define "pyn-docs.selector" -}}
app.kubernetes.io/name: {{ include "pyn-docs.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
