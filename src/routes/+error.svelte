<script lang="ts">
	import IconButton from '@smui/icon-button';
	import Button, { Label } from '@smui/button';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { isOnline } from '#lib/stores.ts';

	onMount(() => {
		setInterval(() => {
			if ($isOnline) {
				location.reload();
			}
		}, 5000); // todo: backoff and handle 404s
	});
</script>

<main style="text-align: center;">
	{#if !$isOnline}
		<IconButton class="material-icons" aria-label="Offline" title="Offline">cloud_off</IconButton>
	{/if}

	<h1>Error {page.status}: {page.error?.message}</h1>

	<Button variant="raised" onclick={() => goto('/', { refreshAll: true })}>
		<Label>Try Again</Label>
	</Button>
</main>
