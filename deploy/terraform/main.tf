# Baseline cluster untuk Vault Ijazah: namespace dengan Pod Security "restricted",
# kuota sumber daya, dan batas default per container.
terraform {
  required_version = ">= 1.6"
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.36"
    }
  }
}

provider "kubernetes" {
  config_path    = var.kubeconfig_path
  config_context = var.kube_context
}

resource "kubernetes_namespace_v1" "vault" {
  metadata {
    name = var.namespace
    labels = {
      "app.kubernetes.io/part-of"                  = "vault-ijazah"
      "pod-security.kubernetes.io/enforce"         = "restricted"
      "pod-security.kubernetes.io/enforce-version" = "latest"
      "pod-security.kubernetes.io/audit"           = "restricted"
      "pod-security.kubernetes.io/warn"            = "restricted"
    }
  }
}

resource "kubernetes_resource_quota_v1" "vault" {
  metadata {
    name      = "vault-quota"
    namespace = kubernetes_namespace_v1.vault.metadata[0].name
  }
  spec {
    hard = {
      "requests.cpu"           = var.quota_cpu_requests
      "requests.memory"        = var.quota_memory_requests
      "limits.cpu"             = var.quota_cpu_limits
      "limits.memory"          = var.quota_memory_limits
      "pods"                   = "20"
      "persistentvolumeclaims" = "5"
      "services.loadbalancers" = "0"
      "services.nodeports"     = "0"
    }
  }
}

resource "kubernetes_limit_range_v1" "vault" {
  metadata {
    name      = "vault-limits"
    namespace = kubernetes_namespace_v1.vault.metadata[0].name
  }
  spec {
    limit {
      type = "Container"
      default = {
        cpu    = "500m"
        memory = "256Mi"
      }
      default_request = {
        cpu    = "50m"
        memory = "64Mi"
      }
      max = {
        cpu    = "2"
        memory = "1Gi"
      }
    }
  }
}
