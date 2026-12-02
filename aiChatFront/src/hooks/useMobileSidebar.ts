import { ref } from 'vue'

const mobileSidebarOpen = ref(false)

export function useMobileSidebar() {
  const toggleMobileSidebar = () => {
    mobileSidebarOpen.value = !mobileSidebarOpen.value
  }

  const closeMobileSidebar = () => {
    mobileSidebarOpen.value = false
  }

  return {
    mobileSidebarOpen,
    toggleMobileSidebar,
    closeMobileSidebar,
  }
}
