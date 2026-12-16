variable "kubeconfig_path" {
  description = "Path kubeconfig"
  type        = string
  default     = "~/.kube/config"
}

variable "kube_context" {
  description = "Context kubectl yang dipakai (misal kind-vault)"
  type        = string
  default     = "kind-vault"
}

variable "namespace" {
  description = "Namespace aplikasi"
  type        = string
  default     = "vault-ijazah"
}

variable "quota_cpu_requests" {
  type    = string
  default = "2"
}

variable "quota_memory_requests" {
  type    = string
  default = "2Gi"
}

variable "quota_cpu_limits" {
  type    = string
  default = "6"
}

variable "quota_memory_limits" {
  type    = string
  default = "4Gi"
}
