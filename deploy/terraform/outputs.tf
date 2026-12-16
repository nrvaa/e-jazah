output "namespace" {
  description = "Namespace yang dibuat"
  value       = kubernetes_namespace_v1.vault.metadata[0].name
}
